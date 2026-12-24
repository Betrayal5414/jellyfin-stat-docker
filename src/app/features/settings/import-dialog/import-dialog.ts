import { HttpClient, HttpContext } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import type { ImportListResponse, ImportRunDto } from '@contracts';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { Message } from '@openng/optimus-ui/message';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { firstValueFrom } from 'rxjs';
import { SILENT_ERRORS, apiErrorCode, apiErrorMessage, apiUrl } from '../../../core/api/api';
import { formatBytes, formatPercent } from '../../../shared/pipes/format';
import { ProgressSteps } from '../../../shared/ui/progress-steps/progress-steps';
import { ImportReport, reportSummary } from '../import-report/import-report';
import { SettingsApi } from '../settings-api';
import { activeLocale } from '../../../core/i18n/active-language';

/** Étapes de la boîte, dans l'ordre ; `done` : import terminé. */
export const IMPORT_STAGES = ['compressing', 'sending', 'simulating', 'ready', 'importing', 'done'] as const;
export type ImportStage = (typeof IMPORT_STAGES)[number];

/** Intervalle de relecture de l'avancement de la simulation et de l'import. */
export const SIMULATION_POLL_MS = 1000;

/**
 * Empreinte du fichier suivi par la boîte, gardée le temps de l'onglet (`sessionStorage`) : après un
 * rafraîchissement, la boîte revient à l'étape où elle en était (vérification, fin de l'import).
 */
export const PENDING_IMPORT_KEY = 'jfs-import-pending';

/** Libellés du stepper, un par étape (`done` n'en a pas : toutes les étapes sont terminées). */
const STEP_LABELS = [$localize`Compression`, $localize`Envoi`, $localize`Simulation`, $localize`Vérification`, $localize`Import`] as const;

const BUSY_TEXT = $localize`Un import est déjà en cours : attendez sa fin.`;
const SIMULATION_FAILED_TEXT = $localize`La simulation a échoué : le fichier n’est peut-être pas un export Jellystat. Détail dans la liste des imports.`;
const IMPORT_FAILED_TEXT = $localize`L’import a échoué : rien n’a été enregistré. Détail dans la liste des imports.`;
const LOST_TEXT = $localize`Le serveur ne suit plus cet import (redémarrage ?) : son état est dans la liste des imports.`;

/** Relectures sans import en cours ni résultat avant de conclure que le serveur a perdu l'import. */
const LOST_AFTER_POLLS = 3;

/** Le serveur n'a plus d'import en cours et aucun résultat n'est arrivé (redémarrage pendant l'import). */
class LostImportError extends Error {}

/** Message d'une erreur de suivi : import perdu, import déjà en cours, ou erreur de l'API. */
function errorText(error: unknown): string {
  if (error instanceof LostImportError) return LOST_TEXT;
  return apiErrorCode(error) === 'CONFLICT' ? BUSY_TEXT : apiErrorMessage(error);
}

function readPending(): string | null {
  try {
    return sessionStorage.getItem(PENDING_IMPORT_KEY);
  } catch {
    return null;
  }
}

function writePending(sha256: string | null): void {
  try {
    if (sha256) sessionStorage.setItem(PENDING_IMPORT_KEY, sha256);
    else sessionStorage.removeItem(PENDING_IMPORT_KEY);
  } catch {
    // Stockage indisponible (navigation privée stricte) : seule la reprise après rafraîchissement manque.
  }
}

/**
 * Boîte de dialogue d'import Jellystat, ouverte dès qu'un fichier est choisi. Un stepper Optimus
 * suit les cinq étapes : compression et envoi (barre de progression), simulation (lignes traitées),
 * vérification du récapitulatif, puis import (lignes traitées).
 *
 * Tant qu'une étape tourne, la boîte ne peut pas être fermée et le navigateur demande confirmation
 * avant de quitter ou de rafraîchir la page. La simulation et l'import se poursuivent sur le serveur :
 * à sa création, la boîte se rattache à l'import en cours (`current` de `GET /imports`) ou au
 * fichier qu'elle suivait dans cet onglet, et reprend à la bonne étape. « Annuler » à la vérification
 * la ferme (la simulation reste importable depuis la liste pendant 7 jours).
 */
@Component({
  selector: 'app-import-dialog',
  imports: [Button, Dialog, Message, ProgressBar, ProgressSteps, ImportReport],
  templateUrl: './import-dialog.html',
  styleUrl: './import-dialog.css',
  host: { '(window:beforeunload)': 'warnBeforeUnload($event)' },
})
export class ImportDialog {
  private readonly api = inject(SettingsApi);
  private readonly http = inject(HttpClient);

  /** Fichier choisi ; la boîte est ouverte tant qu'il est défini (ou qu'elle suit un import repris). */
  readonly file = model<File | null>(null);
  /** La liste des imports est à relire (import lancé, puis terminé). */
  readonly imported = output<void>();
  /** Import réel terminé avec succès (l'assistant de premier lancement se termine à la fermeture). */
  readonly succeeded = output<void>();
  /** La boîte a été fermée (fichier choisi ou import repris). */
  readonly closed = output<void>();
  /** Libellé du bouton qui ferme la boîte une fois l'import terminé. */
  readonly doneLabel = input($localize`Fermer`);

  protected readonly stage = signal<ImportStage>('compressing');
  protected readonly failed = signal(false);
  protected readonly ratio = signal(0);
  protected readonly linesRead = signal(0);
  protected readonly totalLines = signal<number | null>(null);
  /** Simulation réussie (récapitulatif affiché à la vérification). */
  protected readonly run = signal<ImportRunDto | null>(null);
  /** Import réel terminé. */
  protected readonly applied = signal<ImportRunDto | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly applying = signal(false);
  /** Nom du fichier d'un import repris après un rafraîchissement (pas de `File` dans ce cas). */
  private readonly resumedName = signal<string | null>(null);
  /** Numéro de passage : une boîte fermée puis rouverte ignore les réponses de l'ancien passage. */
  private attempt = 0;

  protected readonly visible = computed(() => this.file() !== null || this.resumedName() !== null);
  protected readonly fileLabel = computed(() => {
    const file = this.file();
    return file ? `${file.name} (${formatBytes(file.size)})` : (this.resumedName() ?? '');
  });
  /** Une barre de progression est affichée : une étape tourne. */
  protected readonly inProgress = computed(() => !this.failed() && ['compressing', 'sending', 'simulating', 'importing'].includes(this.stage()));
  /** Compression ou envoi : quitter la page perdrait le fichier (la suite tourne sur le serveur). */
  protected readonly uploading = computed(() => !this.failed() && (this.stage() === 'compressing' || this.stage() === 'sending'));
  /** Une étape tourne ou l'import réel démarre : la page prévient avant d'être quittée. */
  protected readonly locked = computed(() => this.inProgress() || this.applying());
  /** Croix et Échap seulement une fois tout terminé (à la vérification, « Annuler » reste le seul moyen). */
  protected readonly closable = computed(() => this.failed() || this.stage() === 'done');
  protected readonly stepLabels = STEP_LABELS;
  /** Étape en cours du stepper (au-delà de la dernière une fois l'import terminé). */
  protected readonly stageIndex = computed(() => IMPORT_STAGES.indexOf(this.stage()));
  /** Valeur de la barre (0 à 100) ; `null` : avancement inconnu (barre animée). */
  protected readonly percent = computed<number | null>(() => {
    const stage = this.stage();
    if (stage === 'compressing' || stage === 'sending') return Math.round(this.ratio() * 100);
    if (stage === 'simulating' || stage === 'importing') {
      const total = this.totalLines();
      return total ? Math.min(100, Math.round((this.linesRead() / total) * 100)) : null;
    }
    return null;
  });
  protected readonly progressText = computed(() => {
    const stage = this.stage();
    if (stage === 'simulating' || stage === 'importing') {
      const total = this.totalLines();
      const read = this.linesRead().toLocaleString(activeLocale());
      const lines = total ? $localize`${read}:read: lignes sur ${total.toLocaleString(activeLocale())}:total:` : $localize`${read}:read: lignes`;
      return stage === 'simulating' ? $localize`Simulation : ${lines}:lines: · rien n’est encore enregistré` : $localize`Import : ${lines}:lines:`;
    }
    return formatPercent(this.percent() ?? 0);
  });
  protected readonly summary = computed(() => reportSummary(this.run()?.report ?? null));
  protected readonly appliedSummary = computed(() => reportSummary(this.applied()?.report ?? null));

  constructor() {
    effect(() => {
      const file = this.file();
      if (file) untracked(() => void this.start(file));
    });
    inject(DestroyRef).onDestroy(() => (this.attempt += 1));
    void this.resume();
  }

  /** Avertissement du navigateur avant de quitter ou de rafraîchir la page pendant une étape. */
  protected warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.locked()) return;
    event.preventDefault();
    // Navigateurs plus anciens : la demande de confirmation passe par `returnValue`.
    event.returnValue = '';
  }

  protected close(): void {
    this.attempt += 1;
    writePending(null);
    this.resumedName.set(null);
    this.file.set(null);
    this.closed.emit();
  }

  /** Lance l'import réel et suit son avancement jusqu'à la fin. */
  protected async apply(): Promise<void> {
    const run = this.run();
    const sha256 = run?.report?.file.sha256;
    if (!run || !sha256) return;
    const attempt = this.attempt;
    const live = () => attempt === this.attempt;
    this.applying.set(true);
    this.error.set(null);
    try {
      await this.api.applyImport(run.id);
    } catch (error) {
      if (live()) this.error.set(errorText(error));
      return;
    } finally {
      this.applying.set(false);
    }
    this.imported.emit();
    if (!live()) return;
    await this.followApply(sha256, run.id, live);
  }

  private async start(file: File): Promise<void> {
    const attempt = ++this.attempt;
    const live = () => attempt === this.attempt;
    this.resumedName.set(null);
    this.reset();
    try {
      // Un import tourne déjà (autre onglet) : refus avant de compresser et d'envoyer tout le fichier.
      if ((await this.list()).current) {
        if (live()) this.fail(BUSY_TEXT);
        return;
      }
      if (!live()) return;
      const body = await this.api.compress(file, (ratio) => live() && this.ratio.set(ratio));
      if (!live()) return;
      this.stage.set('sending');
      this.ratio.set(0);
      const { sha256 } = await this.api.uploadJellystat(body, file.name, (ratio) => live() && this.ratio.set(ratio));
      if (!live()) return;
      writePending(sha256);
      await this.followSimulation(sha256, 0, live);
    } catch (error) {
      if (live()) this.fail(errorText(error));
    }
  }

  /**
   * Reprise après un rafraîchissement ou un retour sur la page : rattache la boîte à l'import en
   * cours sur le serveur, sinon au dernier passage du fichier suivi dans cet onglet. Rien à
   * reprendre : la boîte reste fermée.
   */
  private async resume(): Promise<void> {
    const attempt = ++this.attempt;
    const live = () => attempt === this.attempt;
    let list: ImportListResponse;
    try {
      list = await this.list();
    } catch {
      return;
    }
    if (!live()) return;
    const current = list.current;
    const sha256 = current?.sha256 ?? readPending();
    if (!sha256) return;
    const runs = list.items.filter((item) => item.report?.file.sha256 === sha256 && item.status !== 'running');
    const lastId = (mode: ImportRunDto['mode']) => Math.max(0, ...runs.filter((item) => item.mode === mode).map((item) => item.id));
    const simulation = runs.find((item) => item.mode === 'dry_run' && item.status === 'success') ?? null;
    const last = runs[0];
    if (!current && !last) {
      writePending(null);
      return;
    }
    this.reset();
    writePending(sha256);
    this.resumedName.set(current?.fileName || last?.fileName || $localize`Export Jellystat`);
    try {
      if (current?.mode === 'dry_run') {
        await this.followSimulation(sha256, lastId('dry_run'), live);
      } else if (current) {
        this.run.set(simulation);
        await this.followApply(sha256, lastId('apply'), live);
      } else if (last!.mode === 'apply') {
        this.run.set(simulation);
        this.finishApply(last!);
      } else if (last!.status === 'success' && last!.canApply) {
        this.run.set(last!);
        this.stage.set('ready');
      } else {
        this.stage.set('simulating');
        this.fail(last!.status === 'success' ? $localize`Cette simulation n’est plus importable : choisissez à nouveau le fichier.` : SIMULATION_FAILED_TEXT);
      }
    } catch (error) {
      if (live()) this.fail(errorText(error));
    }
  }

  /** Suit la simulation du fichier jusqu'au récapitulatif (vérification). */
  private async followSimulation(sha256: string, afterId: number, live: () => boolean): Promise<void> {
    this.stage.set('simulating');
    const run = await this.waitForRun(sha256, 'dry_run', afterId, live);
    if (!run || !live()) return;
    this.run.set(run);
    if (run.status === 'success') this.stage.set('ready');
    else this.fail(SIMULATION_FAILED_TEXT);
  }

  /** Suit l'import réel du fichier jusqu'à sa fin. */
  private async followApply(sha256: string, afterId: number, live: () => boolean): Promise<void> {
    this.stage.set('importing');
    this.linesRead.set(0);
    this.totalLines.set(null);
    try {
      const result = await this.waitForRun(sha256, 'apply', afterId, live);
      if (!result || !live()) return;
      this.imported.emit();
      this.finishApply(result);
    } catch (error) {
      if (live()) this.fail(errorText(error));
    }
  }

  private finishApply(result: ImportRunDto): void {
    this.applied.set(result);
    if (result.status === 'success') {
      this.stage.set('done');
      this.succeeded.emit();
    } else {
      this.stage.set('importing');
      this.fail(IMPORT_FAILED_TEXT);
    }
  }

  private reset(): void {
    this.stage.set('compressing');
    this.failed.set(false);
    this.ratio.set(0);
    this.linesRead.set(0);
    this.totalLines.set(null);
    this.run.set(null);
    this.applied.set(null);
    this.error.set(null);
  }

  private fail(message: string): void {
    this.failed.set(true);
    this.error.set(message);
  }

  private list(): Promise<ImportListResponse> {
    return firstValueFrom(this.http.get<ImportListResponse>(apiUrl('imports'), { context: new HttpContext().set(SILENT_ERRORS, true) }));
  }

  /**
   * Relit les imports jusqu'à la fin du passage (`mode`) du fichier envoyé, postérieur à `afterId`
   * (un fichier déjà importé a d'anciens passages terminés), en suivant les lignes traitées. Plus
   * d'import en cours et toujours pas de résultat après quelques relectures : `LostImportError`.
   */
  private async waitForRun(sha256: string, mode: ImportRunDto['mode'], afterId: number, live: () => boolean): Promise<ImportRunDto | null> {
    let idle = 0;
    while (live()) {
      const list = await this.list();
      const run = list.items.find((item) => item.mode === mode && item.id > afterId && item.report?.file.sha256 === sha256 && item.status !== 'running');
      if (run && list.current === null) return run;
      idle = list.current === null ? idle + 1 : 0;
      if (idle >= LOST_AFTER_POLLS) throw new LostImportError();
      if (list.current?.mode === mode) {
        this.linesRead.set(list.current.linesRead);
        this.totalLines.set(list.current.totalLines);
      }
      await new Promise((resolve) => setTimeout(resolve, SIMULATION_POLL_MS));
    }
    return null;
  }
}
