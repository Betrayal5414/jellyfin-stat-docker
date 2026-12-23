import type { Logger } from '../../lib/logger.js';
import type { SyncRepository } from '../../repositories/sync.repository.js';

/**
 * Planificateur des tâches de synchronisation, persistant :
 * - réglages et prochaine exécution dans `sync_jobs`, historique dans `sync_runs` ;
 * - au démarrage, les exécutions restées « en cours » (arrêt du backend) passent en « interrompue »
 *   et la tâche est reprogrammée ; une tâche jamais exécutée démarre peu après le lancement ;
 * - une seule tâche à la fois (charge maîtrisée sur Jellyfin et la base, serveur mutualisé) ;
 * - lancement manuel possible ; une tâche déjà en cours ou en attente n'est pas dupliquée ;
 * - réglages modifiables (activation, intervalle, heure d'une tâche quotidienne) : la prochaine
 *   exécution est recalculée aussitôt. Une tâche suspendue peut toujours être lancée à la main.
 */

export type JobTrigger = 'schedule' | 'manual' | 'startup';

export interface JobContext {
  signal: AbortSignal;
  trigger: JobTrigger;
}

export interface JobDefinition {
  name: string;
  label: string;
  defaultIntervalMinutes: number;
  /** Bornes de l'intervalle modifiable, en minutes (par défaut : 5 minutes à 7 jours). */
  intervalBounds?: IntervalBounds;
  run(context: JobContext): Promise<unknown>;
  /**
   * Tâche quotidienne à heure fixe : heure locale par défaut (0 à 23), modifiable ensuite.
   * Va de pair avec `nextRunAt` ; l'intervalle ne sert alors qu'en cas d'erreur de calcul.
   */
  defaultDailyHour?: number;
  /**
   * Prochaine exécution à heure fixe (ex. chaque nuit) au lieu de « fin + intervalle ».
   * En cas d'erreur, l'intervalle s'applique.
   */
  nextRunAt?(after: Date, dailyHour: number | null): Promise<Date>;
}

export interface IntervalBounds {
  min: number;
  max: number;
}

export const DEFAULT_INTERVAL_BOUNDS: Readonly<IntervalBounds> = { min: 5, max: 7 * 24 * 60 };

/** Réglages modifiables d'une tâche ; un champ absent est conservé. */
export interface JobSettingsPatch {
  enabled?: boolean;
  intervalMinutes?: number;
  dailyHour?: number;
}

export type ConfigureOutcome = { ok: true } | { ok: false; reason: 'unknown_job' } | { ok: false; reason: 'invalid'; message: string };

export interface JobStatus {
  name: string;
  label: string;
  enabled: boolean;
  intervalMinutes: number;
  intervalBounds: IntervalBounds;
  /** `daily` : chaque jour à `dailyHour` (heure locale) ; `interval` : fin de la précédente + intervalle. */
  schedule: 'interval' | 'daily';
  dailyHour: number | null;
  lastRunAt: Date | null;
  nextRunAt: Date | null;
  lastStatus: 'success' | 'failed' | 'interrupted' | null;
  running: boolean;
  queued: boolean;
}

export interface SchedulerOptions {
  tickMs: number;
  firstRunDelayMs: number;
}

export const DEFAULT_SCHEDULER_OPTIONS: Readonly<SchedulerOptions> = { tickMs: 30_000, firstRunDelayMs: 10_000 };

/** Tâche quotidienne à heure fixe (heure modifiable) plutôt qu'à intervalle. */
function isDaily(job: JobDefinition): boolean {
  return job.nextRunAt !== undefined && job.defaultDailyHour !== undefined;
}

export function nextRunAfter(from: Date, intervalMinutes: number): Date {
  return new Date(from.getTime() + intervalMinutes * 60_000);
}

export class JobScheduler {
  private readonly jobs: Map<string, JobDefinition>;
  private readonly options: SchedulerOptions;
  private readonly now: () => Date;
  private readonly queue: { name: string; trigger: JobTrigger }[] = [];
  private running: { name: string; controller: AbortController; done: Promise<void> } | null = null;
  private timer: NodeJS.Timeout | null = null;
  private started = false;

  constructor(
    private readonly repository: SyncRepository,
    jobs: readonly JobDefinition[],
    private readonly logger: Logger,
    options: Partial<SchedulerOptions> = {},
    now?: () => Date,
  ) {
    this.jobs = new Map(jobs.map((job) => [job.name, job]));
    this.options = { ...DEFAULT_SCHEDULER_OPTIONS, ...options };
    this.now = now ?? (() => new Date());
  }

  /** Le planificateur tourne (démarré par main.ts, jamais dans les tests sauf demande). */
  get isStarted(): boolean {
    return this.started;
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const now = this.now();
    await this.ensureJobs();

    const interrupted = await this.repository.interruptRunningRuns(now);
    if (interrupted.length > 0) this.logger.warn({ jobs: interrupted }, 'tâches interrompues par un arrêt : reprogrammées');

    const firstRun = new Date(now.getTime() + this.options.firstRunDelayMs);
    for (const job of await this.repository.listJobs()) {
      if (this.jobs.has(job.name) && (job.nextRunAt === null || interrupted.includes(job.name))) {
        await this.repository.scheduleJob(job.name, firstRun);
      }
    }
    this.timer = setInterval(() => void this.tick(), this.options.tickMs);
  }

  /** Arrête le planificateur ; la tâche en cours est interrompue proprement. */
  async stop(): Promise<void> {
    this.started = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.queue.length = 0;
    const current = this.running;
    if (current) {
      current.controller.abort();
      await current.done;
    }
  }

  /**
   * Connexion au serveur de médias enregistrée ou modifiée (assistant de premier lancement,
   * Paramètres) : toutes les tâches qui interrogent Jellyfin (catalogue complet, nouveautés,
   * rattrapage par le journal d'activité), sans attendre leur échéance. Indispensable au premier
   * lancement : celles lancées au démarrage ont échoué faute de connexion ; le catalogue complet ne
   * reviendrait que le lendemain, et les autres garderaient un échec qui n'a plus lieu d'être. Sans effet si le planificateur n'est pas
   * démarré (tests, commandes).
   */
  connectionChanged(): void {
    if (!this.started) return;
    for (const name of ['catalog_full', 'catalog_recent', 'activity_reconcile']) this.request(name, 'manual');
  }

  /** Lance une tâche dès que possible. Refusé si elle est déjà en cours ou en attente. */
  request(name: string, trigger: JobTrigger = 'manual'): 'accepted' | 'already_queued' | 'unknown_job' {
    if (!this.jobs.has(name)) return 'unknown_job';
    if (this.running?.name === name || this.queue.some((q) => q.name === name)) return 'already_queued';
    this.queue.push({ name, trigger });
    void this.drain();
    return 'accepted';
  }

  /** Exécute une tâche immédiatement et attend son résultat (ligne de commande). */
  async runOnce(name: string, trigger: JobTrigger = 'manual'): Promise<{ status: 'success' | 'failed'; stats: unknown; error: string | null }> {
    const job = this.jobs.get(name);
    if (!job) throw new Error(`Tâche inconnue : ${name}`);
    await this.ensureJobs();
    return this.execute(job, trigger, new AbortController());
  }

  /** État des tâches, dans l'ordre de leur définition (catalogue complet, nouveautés, rattrapage…). */
  async getStatus(): Promise<JobStatus[]> {
    const order = [...this.jobs.keys()];
    const rows = await this.repository.listJobs();
    return rows
      .filter((row) => this.jobs.has(row.name))
      .sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name))
      .map((row) => {
        const job = this.jobs.get(row.name);
        return {
          ...row,
          label: job?.label ?? row.name,
          intervalBounds: { ...(job?.intervalBounds ?? DEFAULT_INTERVAL_BOUNDS) },
          schedule: job && isDaily(job) ? ('daily' as const) : ('interval' as const),
          running: this.running?.name === row.name,
          queued: this.queue.some((q) => q.name === row.name),
        };
      });
  }

  /**
   * Modifie les réglages d'une tâche et recalcule sa prochaine exécution :
   * - intervalle : dernière exécution + nouvel intervalle (au plus tôt maintenant) ;
   * - heure quotidienne : prochaine occurrence de cette heure.
   * Suspendre une tâche n'interrompt pas une exécution en cours.
   */
  async configure(name: string, patch: JobSettingsPatch): Promise<ConfigureOutcome> {
    const job = this.jobs.get(name);
    if (!job) return { ok: false, reason: 'unknown_job' };
    const daily = isDaily(job);
    const bounds = job.intervalBounds ?? DEFAULT_INTERVAL_BOUNDS;
    if (patch.intervalMinutes !== undefined) {
      if (daily) return { ok: false, reason: 'invalid', message: 'Cette tâche s’exécute chaque jour à heure fixe : modifiez son heure, pas son intervalle.' };
      if (!Number.isInteger(patch.intervalMinutes) || patch.intervalMinutes < bounds.min || patch.intervalMinutes > bounds.max) {
        return { ok: false, reason: 'invalid', message: `L’intervalle doit être compris entre ${bounds.min} et ${bounds.max} minutes.` };
      }
    }
    if (patch.dailyHour !== undefined) {
      if (!daily) return { ok: false, reason: 'invalid', message: 'Cette tâche s’exécute à intervalle régulier : elle n’a pas d’heure fixe.' };
      if (!Number.isInteger(patch.dailyHour) || patch.dailyHour < 0 || patch.dailyHour > 23) {
        return { ok: false, reason: 'invalid', message: 'L’heure doit être comprise entre 0 et 23.' };
      }
    }
    await this.ensureJobs();
    const row = (await this.repository.listJobs()).find((entry) => entry.name === name);
    const now = this.now();
    let nextRunAt: Date | undefined;
    if (patch.intervalMinutes !== undefined && patch.intervalMinutes !== row?.intervalMinutes) {
      const due = nextRunAfter(row?.lastRunAt ?? now, patch.intervalMinutes);
      nextRunAt = due.getTime() < now.getTime() ? now : due;
    }
    if (patch.dailyHour !== undefined && patch.dailyHour !== row?.dailyHour && job.nextRunAt) {
      nextRunAt = await job.nextRunAt(now, patch.dailyHour);
    }
    await this.repository.updateJob(name, { ...patch, ...(nextRunAt ? { nextRunAt } : {}) });
    return { ok: true };
  }

  /**
   * Recalcule la prochaine exécution d'une tâche à heure fixe dont la règle a changé hors de
   * `configure` (fréquence des sauvegardes).
   */
  async reschedule(name: string): Promise<void> {
    const job = this.jobs.get(name);
    if (!job?.nextRunAt) return;
    await this.ensureJobs();
    const row = (await this.repository.listJobs()).find((entry) => entry.name === name);
    await this.repository.scheduleJob(name, await job.nextRunAt(this.now(), row?.dailyHour ?? job.defaultDailyHour ?? null));
  }

  /** Vérifie les tâches arrivées à échéance (appelé périodiquement ; public pour les tests). */
  async tick(): Promise<void> {
    if (!this.started) return;
    const now = this.now();
    for (const job of await this.repository.listJobs()) {
      if (job.enabled && this.jobs.has(job.name) && job.nextRunAt !== null && job.nextRunAt <= now) {
        this.request(job.name, 'schedule');
      }
    }
  }

  /** Attend que la file soit vide (tests). */
  async whenIdle(): Promise<void> {
    while (this.running || this.queue.length > 0) {
      await (this.running?.done ?? new Promise((resolve) => setTimeout(resolve, 5)));
    }
  }

  private async ensureJobs(): Promise<void> {
    for (const job of this.jobs.values()) await this.repository.ensureJob(job.name, job.defaultIntervalMinutes, job.defaultDailyHour ?? null);
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    const next = this.queue.shift();
    if (!next) return;
    const job = this.jobs.get(next.name);
    if (!job) return;
    const controller = new AbortController();
    // Une erreur hors de la tâche elle-même (base indisponible au moment d'enregistrer l'exécution)
    // ne doit jamais bloquer la file : elle est journalisée et la tâche suivante démarre.
    const done = this.execute(job, next.trigger, controller).then(
      () => undefined,
      (error: unknown) => this.logger.error({ job: job.name, err: error }, 'exécution d’une tâche impossible'),
    );
    this.running = { name: job.name, controller, done };
    await done;
    this.running = null;
    void this.drain();
  }

  private async execute(
    job: JobDefinition,
    trigger: JobTrigger,
    controller: AbortController,
  ): Promise<{ status: 'success' | 'failed'; stats: unknown; error: string | null }> {
    const startedAt = this.now();
    const runId = await this.repository.startRun(job.name, trigger, startedAt);
    const row = (await this.repository.listJobs()).find((entry) => entry.name === job.name);
    const interval = row?.intervalMinutes ?? job.defaultIntervalMinutes;
    const nextRun = async (finishedAt: Date): Promise<Date> => {
      if (!job.nextRunAt) return nextRunAfter(finishedAt, interval);
      try {
        return await job.nextRunAt(finishedAt, row?.dailyHour ?? job.defaultDailyHour ?? null);
      } catch (error) {
        this.logger.warn({ job: job.name, err: error }, 'heure de la prochaine exécution incalculable : intervalle appliqué');
        return nextRunAfter(finishedAt, interval);
      }
    };
    try {
      const stats = await job.run({ signal: controller.signal, trigger });
      const finishedAt = this.now();
      await this.repository.finishRun(runId, 'success', finishedAt, stats, null);
      await this.repository.completeJob(job.name, 'success', finishedAt, await nextRun(finishedAt));
      return { status: 'success', stats, error: null };
    } catch (error) {
      const finishedAt = this.now();
      const message = error instanceof Error ? error.message : String(error);
      const status = controller.signal.aborted ? 'interrupted' : 'failed';
      await this.repository.finishRun(runId, status, finishedAt, null, message);
      await this.repository.completeJob(job.name, status, finishedAt, await nextRun(finishedAt));
      this.logger.error({ job: job.name, err: message }, 'échec d’une tâche de synchronisation');
      return { status: 'failed', stats: null, error: message };
    }
  }
}
