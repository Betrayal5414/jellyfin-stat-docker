import { Component, type ElementRef, afterNextRender, computed, inject, output, signal, viewChild } from '@angular/core';
import type { RestoreStatusDto } from '@contracts';
import { Button } from '@openng/optimus-ui/button';
import { FileUpload, type FileUploadHandlerEvent } from '@openng/optimus-ui/fileupload';
import { Message } from '@openng/optimus-ui/message';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { apiErrorMessage } from '../../../core/api/api';
import { pollWhileVisible } from '../../../core/polling/poll-while-visible';
import { SetupState } from '../../../core/setup/setup-state';
import type { ProgressStep } from '../../../interfaces/progress-step';
import { RESTORE_POLL_MS, STEP_CLASSES } from '../../settings/restore-dialog/restore-dialog';
import { Divider } from '@openng/optimus-ui/divider';

/** Étapes affichées pendant la reprise. */
export const HISTORY_IMPORT_STEPS = ['Envoi du fichier', 'Vérification du fichier', 'Chargement des lectures', 'Calcul des statistiques'];

const STATE_TEXT: Record<ProgressStep['state'], string> = { done: 'terminé', active: 'en cours', failed: 'en échec', todo: 'à venir' };

/** Taille maximale acceptée par le serveur (2 Go). */
export const MAX_HISTORY_FILE_BYTES = 2 * 1024 * 1024 * 1024;

/** Étape affichée pour une étape de la restauration côté serveur. */
export function historyStepIndex(step: RestoreStatusDto['step']): number {
  return step === 'stats' ? 3 : 2;
}

/**
 * Dernière étape de l'assistant (facultative) : reprendre l'historique d'une autre installation de
 * Jellyfin Stat à partir d'une de ses sauvegardes SQL. Le compte et la connexion Jellyfin restent
 * ceux de l'assistant. Avancement : envoi (barre), vérification (réponse du serveur), puis les étapes
 * de la restauration lues dans `GET /maintenance`. Échec : message, et la base revient à son état
 * d'avant ; l'utilisateur peut réessayer ou passer.
 */
@Component({
  selector: 'app-setup-history-import',
  imports: [Button, FileUpload, Message, ProgressBar, Divider],
  templateUrl: './setup-history-import.html',
  styleUrl: './setup-history-import.css',
})
export class SetupHistoryImport {
  private readonly setup = inject(SetupState);

  /** Reprise réussie, ou étape passée. */
  readonly done = output<void>();

  protected readonly file = signal<File | null>(null);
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
    if (this.rollingBack()) steps.push({ value: steps.length + 1, label: 'Retour à l’état d’avant', state: 'active', stateText: STATE_TEXT.active });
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
    return size >= 1_048_576 ? `${(size / 1_048_576).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo` : `${Math.max(1, Math.round(size / 1024))} ko`;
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
      detail = (await this.setup.historyImportStatus()).restore?.error ?? null;
    } catch {
      // Message générique ci-dessous.
    }
    const cause = detail ? `La reprise a échoué : ${detail}` : 'La reprise a échoué.';
    this.fail(rolledBack ? `${cause} Rien n’a changé : vous pouvez réessayer ou passer.` : cause);
  }

  private fail(message: string): void {
    this.polling = false;
    this.rollingBack.set(false);
    this.phase.set('choose');
    this.error.set(message);
  }
}
