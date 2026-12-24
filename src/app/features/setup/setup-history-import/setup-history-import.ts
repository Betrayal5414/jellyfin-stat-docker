import { Component, type ElementRef, afterNextRender, computed, inject, output, signal, viewChild } from '@angular/core';
import type { RestoreStatusDto } from '@contracts';
import { Button } from '@openng/optimus-ui/button';
import { FileUpload, type FileUploadHandlerEvent } from '@openng/optimus-ui/fileupload';
import { Message } from '@openng/optimus-ui/message';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { apiErrorMessage, restoreErrorText } from '../../../core/api/api';
import { pollWhileVisible } from '../../../core/polling/poll-while-visible';
import { SetupState } from '../../../core/setup/setup-state';
import type { ProgressStep } from '../../../interfaces/progress-step';
import { RESTORE_POLL_MS, STEP_CLASSES } from '../../settings/restore-dialog/restore-dialog';
import { Divider } from '@openng/optimus-ui/divider';
import { Tag } from '@openng/optimus-ui/tag';
import { ImportDialog } from '../../settings/import-dialog/import-dialog';
import { activeLocale } from '../../../core/i18n/active-language';

/** Étapes affichées pendant la reprise. */
export const HISTORY_IMPORT_STEPS = [$localize`Envoi du fichier`, $localize`Vérification du fichier`, $localize`Chargement des lectures`, $localize`Calcul des statistiques`];

const STATE_TEXT: Record<ProgressStep['state'], string> = { done: $localize`terminé`, active: $localize`en cours`, failed: $localize`en échec`, todo: $localize`à venir` };

/** Taille maximale acceptée par le serveur (2 Go). */
export const MAX_HISTORY_FILE_BYTES = 2 * 1024 * 1024 * 1024;

/** Format reconnu à l'extension : sauvegarde de Jellyfin Stat (SQL) ou export Jellystat (JSON). */
export type HistoryFileKind = 'backup' | 'jellystat';

/** Formats acceptés par le choix du fichier. */
export const HISTORY_FILE_ACCEPT = '.gz,.sql,.json,.jsonl,application/gzip,application/sql,application/json,application/x-ndjson';

/** Reconnaît le fichier à son extension ; `null` : format non pris en charge. */
export function historyFileKind(name: string): HistoryFileKind | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.sql.gz') || lower.endsWith('.sql') || lower.endsWith('.gz')) return 'backup';
  if (lower.endsWith('.json') || lower.endsWith('.jsonl')) return 'jellystat';
  return null;
}

/** Étape affichée pour une étape de la restauration côté serveur. */
export function historyStepIndex(step: RestoreStatusDto['step']): number {
  return step === 'stats' ? 3 : 2;
}

/**
 * Dernière étape de l'assistant (facultative) : importer un historique, reconnu à l'extension du
 * fichier. Un export Jellystat (`.json`, `.jsonl`) ouvre la boîte d'import des paramètres
 * (simulation, récapitulatif, import) ; l'assistant se termine quand elle est fermée après un import
 * réussi. Après un rafraîchissement, la boîte se rattache d'elle-même à l'import en cours. Une sauvegarde de Jellyfin Stat (SQL) reprend l'historique d'une autre installation ; le
 * compte et la connexion Jellyfin restent ceux de l'assistant. Avancement : envoi (barre), vérification (réponse du serveur), puis les étapes
 * de la restauration lues dans `GET /maintenance`. Échec : message, et la base revient à son état
 * d'avant ; l'utilisateur peut réessayer ou passer.
 */
@Component({
  selector: 'app-setup-history-import',
  imports: [Button, FileUpload, Message, ProgressBar, Divider, Tag, ImportDialog],
  templateUrl: './setup-history-import.html',
  styleUrl: './setup-history-import.css',
})
export class SetupHistoryImport {
  private readonly setup = inject(SetupState);

  /** Reprise réussie, ou étape passée. */
  readonly done = output<void>();

  protected readonly file = signal<File | null>(null);
  protected readonly kind = computed(() => {
    const file = this.file();
    return file ? historyFileKind(file.name) : null;
  });
  protected readonly accept = HISTORY_FILE_ACCEPT;
  /** Export Jellystat transmis à la boîte d'import (ouverte tant qu'il est défini). */
  protected readonly jellystatFile = signal<File | null>(null);
  /** Import Jellystat réussi : la fermeture de la boîte termine l'assistant. */
  private jellystatImported = false;
  /** `choose` : choix du fichier ; ensuite, l'étape affichée (index de `HISTORY_IMPORT_STEPS`). */
  protected readonly phase = signal<'choose' | 'running'>('choose');
  protected readonly stepIndex = signal(0);
  protected readonly uploadRatio = signal(0);
  protected readonly rollingBack = signal(false);
  protected readonly skipping = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly maxBytes = MAX_HISTORY_FILE_BYTES;
  protected readonly stepClasses = STEP_CLASSES;
  protected readonly barTokens = { root: { height: '0.375rem' } };

  protected readonly steps = computed<ProgressStep[]>(() => {
    const current = this.stepIndex();
    const steps = HISTORY_IMPORT_STEPS.map((label, i): ProgressStep => {
      const state = i < current ? 'done' : i === current ? (this.rollingBack() ? 'failed' : 'active') : 'todo';
      return { value: i + 1, label, state, stateText: STATE_TEXT[state] };
    });
    if (this.rollingBack()) steps.push({ value: steps.length + 1, label: $localize`Retour à l’état d’avant`, state: 'active', stateText: STATE_TEXT.active });
    return steps;
  });
  protected readonly currentStep = computed(() => this.steps().find((step) => step.state === 'active')?.label ?? '');
  /** Barre : progression de l'envoi, puis milieu de l'étape en cours. */
  protected readonly percent = computed(() => {
    const total = HISTORY_IMPORT_STEPS.length;
    if (this.stepIndex() === 0) return Math.round((this.uploadRatio() / total) * 100);
    return Math.round(((this.stepIndex() + 0.5) / total) * 100);
  });
  protected readonly fileSize = computed(() => {
    const size = this.file()?.size ?? 0;
    return size >= 1_048_576 ? `${(size / 1_048_576).toLocaleString(activeLocale(), { maximumFractionDigits: 1 })} Mo` : `${Math.max(1, Math.round(size / 1024))} ko`;
  });

  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  private polling = false;

  constructor() {
    afterNextRender(() => this.title().nativeElement.focus());
    pollWhileVisible(() => {
      if (this.polling) void this.poll();
    }, RESTORE_POLL_MS);
  }

  protected choose(event: FileUploadHandlerEvent, uploader: FileUpload): void {
    const [file] = event.files;
    uploader.clear();
    if (!file) return;
    this.error.set(null);
    this.file.set(file);
  }

  protected async start(): Promise<void> {
    const file = this.file();
    if (!file || this.phase() === 'running') return;
    this.error.set(null);
    const kind = historyFileKind(file.name);
    if (kind === null) {
      this.error.set($localize`Fichier non reconnu : choisissez une sauvegarde de Jellyfin Stat (.sql.gz, .sql) ou un export Jellystat (.json).`);
      return;
    }
    if (kind === 'jellystat') {
      this.jellystatFile.set(file);
      return;
    }
    this.rollingBack.set(false);
    this.uploadRatio.set(0);
    this.stepIndex.set(0);
    this.phase.set('running');
    try {
      await this.setup.startHistoryImport(file, (ratio) => {
        this.uploadRatio.set(ratio);
        if (ratio >= 1) this.stepIndex.set(1);
      });
    } catch (error) {
      this.fail(apiErrorMessage(error));
      return;
    }
    this.stepIndex.set(2);
    this.polling = true;
  }

  protected async skip(): Promise<void> {
    this.error.set(null);
    this.skipping.set(true);
    try {
      await this.setup.skipHistoryImport();
      this.done.emit();
    } catch (error) {
      this.error.set(apiErrorMessage(error));
    } finally {
      this.skipping.set(false);
    }
  }

  /** Import Jellystat terminé avec succès. */
  protected jellystatSucceeded(): void {
    this.jellystatImported = true;
  }

  /**
   * Boîte d'import fermée (fichier choisi, ou import repris après un rafraîchissement) : après un
   * import réussi, l'étape est faite et l'assistant se termine.
   */
  protected dialogClosed(): void {
    this.jellystatFile.set(null);
    if (this.jellystatImported) void this.skip();
  }

  /** Lit l'avancement ; une erreur passagère (réseau) est ignorée, l'appel suivant reprendra. */
  private async poll(): Promise<void> {
    let restore: RestoreStatusDto | null;
    try {
      restore = (await this.setup.maintenance()).restore;
    } catch {
      return;
    }
    if (!this.polling || !restore) return;
    if (restore.step === 'rollback') this.rollingBack.set(true);
    else if (restore.step) this.stepIndex.set(historyStepIndex(restore.step));
    if (restore.state === 'succeeded') {
      this.polling = false;
      this.stepIndex.set(HISTORY_IMPORT_STEPS.length);
      this.setup.historyImportDone();
      this.done.emit();
    } else if (restore.state === 'failed') {
      this.polling = false;
      await this.reportFailure(restore.rolledBack);
    }
  }

  private async reportFailure(rolledBack: boolean): Promise<void> {
    let detail: string | null = null;
    try {
      const restore = (await this.setup.historyImportStatus()).restore;
      detail = restore ? restoreErrorText(restore) : null;
    } catch {
      // Message générique ci-dessous.
    }
    const cause = detail ? $localize`La reprise a échoué : ${detail}:detail:` : $localize`La reprise a échoué.`;
    this.fail(rolledBack ? `${cause} ${$localize`Rien n’a changé : vous pouvez réessayer ou passer.`}` : cause);
  }

  private fail(message: string): void {
    this.polling = false;
    this.rollingBack.set(false);
    this.phase.set('choose');
    this.error.set(message);
  }
}
