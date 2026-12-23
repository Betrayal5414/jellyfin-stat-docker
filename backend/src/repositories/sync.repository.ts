import type { Db } from '../db/database.js';
import type { RunStatus, SyncRunsTable } from '../db/schema.js';

export interface SyncJobRow {
  name: string;
  enabled: boolean;
  intervalMinutes: number;
  /** Heure locale d'une tâche quotidienne à heure fixe ; `null` pour une tâche à intervalle. */
  dailyHour: number | null;
  lastRunAt: Date | null;
  nextRunAt: Date | null;
  lastStatus: Exclude<RunStatus, 'running'> | null;
}

export interface SyncRunRow {
  id: number;
  jobName: string;
  trigger: SyncRunsTable['trigger_type'];
  startedAt: Date;
  finishedAt: Date | null;
  status: RunStatus;
  stats: unknown;
  error: string | null;
}

/** Tâches planifiées, exécutions et état de reprise (tables sync_jobs, sync_runs, sync_state). */
export class SyncRepository {
  constructor(private readonly db: Db) {}

  /**
   * Crée la tâche si elle n'existe pas (ses réglages existants ne sont jamais écrasés). Une tâche
   * quotidienne créée avant la migration 0008 reçoit l'heure par défaut.
   */
  async ensureJob(name: string, intervalMinutes: number, dailyHour: number | null = null): Promise<void> {
    await this.db
      .insertInto('sync_jobs')
      .values({ name, interval_minutes: intervalMinutes, daily_hour: dailyHour })
      .onDuplicateKeyUpdate({ name })
      .execute();
    if (dailyHour !== null) {
      await this.db.updateTable('sync_jobs').set({ daily_hour: dailyHour }).where('name', '=', name).where('daily_hour', 'is', null).execute();
    }
  }

  /** Modifie les réglages d'une tâche (champs absents conservés). */
  async updateJob(name: string, patch: { enabled?: boolean; intervalMinutes?: number; dailyHour?: number; nextRunAt?: Date }): Promise<void> {
    const values = {
      ...(patch.enabled === undefined ? {} : { enabled: patch.enabled ? 1 : 0 }),
      ...(patch.intervalMinutes === undefined ? {} : { interval_minutes: patch.intervalMinutes }),
      ...(patch.dailyHour === undefined ? {} : { daily_hour: patch.dailyHour }),
      ...(patch.nextRunAt === undefined ? {} : { next_run_at: patch.nextRunAt }),
    };
    if (Object.keys(values).length === 0) return;
    await this.db.updateTable('sync_jobs').set(values).where('name', '=', name).execute();
  }

  async listJobs(): Promise<SyncJobRow[]> {
    const rows = await this.db.selectFrom('sync_jobs').selectAll().orderBy('name').execute();
    return rows.map((row) => ({
      name: row.name,
      enabled: row.enabled === 1,
      intervalMinutes: row.interval_minutes,
      dailyHour: row.daily_hour,
      lastRunAt: row.last_run_at,
      nextRunAt: row.next_run_at,
      lastStatus: row.last_status,
    }));
  }

  async scheduleJob(name: string, nextRunAt: Date): Promise<void> {
    await this.db.updateTable('sync_jobs').set({ next_run_at: nextRunAt }).where('name', '=', name).execute();
  }

  async completeJob(name: string, status: Exclude<RunStatus, 'running'>, lastRunAt: Date, nextRunAt: Date): Promise<void> {
    await this.db
      .updateTable('sync_jobs')
      .set({ last_status: status, last_run_at: lastRunAt, next_run_at: nextRunAt })
      .where('name', '=', name)
      .execute();
  }

  async startRun(jobName: string, trigger: SyncRunsTable['trigger_type'], startedAt: Date): Promise<number> {
    const result = await this.db
      .insertInto('sync_runs')
      .values({ job_name: jobName, trigger_type: trigger, started_at: startedAt, status: 'running' })
      .executeTakeFirstOrThrow();
    return Number(result.insertId);
  }

  async finishRun(id: number, status: Exclude<RunStatus, 'running'>, finishedAt: Date, stats: unknown, error: string | null): Promise<void> {
    await this.db
      .updateTable('sync_runs')
      .set({ status, finished_at: finishedAt, stats: stats === undefined ? null : JSON.stringify(stats), error: error?.slice(0, 2000) ?? null })
      .where('id', '=', id)
      .execute();
  }

  /** Au démarrage : les exécutions restées « en cours » (arrêt du backend) passent en « interrompue ». */
  async interruptRunningRuns(at: Date): Promise<string[]> {
    const running = await this.db.selectFrom('sync_runs').select('job_name').where('status', '=', 'running').execute();
    if (running.length === 0) return [];
    await this.db.updateTable('sync_runs').set({ status: 'interrupted', finished_at: at }).where('status', '=', 'running').execute();
    const names = [...new Set(running.map((row) => row.job_name))];
    await this.db.updateTable('sync_jobs').set({ last_status: 'interrupted' }).where('name', 'in', names).execute();
    return names;
  }

  async listRuns(query: { jobName?: string; limit: number }): Promise<SyncRunRow[]> {
    let builder = this.db.selectFrom('sync_runs').selectAll().orderBy('id', 'desc').limit(query.limit);
    if (query.jobName) builder = builder.where('job_name', '=', query.jobName);
    return (await builder.execute()).map((row) => ({
      id: row.id,
      jobName: row.job_name,
      trigger: row.trigger_type,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      status: row.status,
      stats: row.stats === null ? null : (JSON.parse(row.stats) as unknown),
      error: row.error,
    }));
  }

  async getState(key: string): Promise<unknown> {
    const row = await this.db.selectFrom('sync_state').select('value').where('key', '=', key).executeTakeFirst();
    return row === undefined ? undefined : (JSON.parse(row.value) as unknown);
  }

  async setState(key: string, value: unknown): Promise<void> {
    const json = JSON.stringify(value);
    await this.db.insertInto('sync_state').values({ key, value: json }).onDuplicateKeyUpdate({ value: json }).execute();
  }
}
