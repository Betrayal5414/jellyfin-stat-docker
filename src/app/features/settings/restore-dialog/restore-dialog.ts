import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, model, output, signal } from '@angular/core';
import { FormField, FormRoot, form, maxLength } from '@angular/forms/signals';
import type { BackupDto, RestoreStatusDto, RestoreStep } from '@contracts';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Message } from '@openng/optimus-ui/message';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { apiErrorMessage } from '../../../core/api/api';
import { AuthService } from '../../../core/auth/auth.service';
import { pollWhileVisible } from '../../../core/polling/poll-while-visible';
import type { ProgressStep } from '../../../interfaces/progress-step';
import { SettingsApi } from '../settings-api';
import { DATE_TIME_FORMAT } from '../../../shared/pipes/format';

/** Étapes affichées, dans l'ordre du serveur (le retour en arrière s'affiche en message). */
export const RESTORE_STEPS: readonly RestoreStep[] = ['safety_backup', 'restore', 'migrate', 'stats'];
const STEP_LABELS = [$localize`Sauvegarde de sécurité`, $localize`Restauration de la base`, $localize`Mise à jour de la structure`, $localize`Reconstruction des statistiques`];

const STATE_TEXT: Record<ProgressStep['state'], string> = { done: $localize`terminé`, active: $localize`en cours`, failed: $localize`en échec`, todo: $localize`à venir` };

/** Couleur de chaque état (vert et rouge en nuance 700 sur fond clair : contraste AA du texte). */
export const STEP_CLASSES: Record<ProgressStep['state'], string> = {
  done: 'text-green-700 dark:text-green-400',
  active: 'font-semibold',
  failed: 'text-red-700 dark:text-red-400',
  todo: 'text-muted-color',
};

/** Intervalle du suivi de la restauration. */
export const RESTORE_POLL_MS = 1000;

/**
 * Restauration d'une sauvegarde (onglet Données) :
 * 1. confirmation : ce qui va se passer, puis le nom de la base à recopier (bouton inactif sinon) ;
 * 2. avancement : barre fine, puis la liste des étapes (coche, icône qui tourne, rond vide), lues dans `GET /maintenance` (route publique, les sessions étant fermées à
 *    la fin), fenêtre impossible à fermer ;
 * 3. réussite : retour à la connexion, qui affiche la date de la sauvegarde ; échec : la fenêtre se
 *    ferme et la carte des sauvegardes affiche le message (`finished`).
 */
@Component({
  selector: 'app-restore-dialog',
  imports: [DatePipe, FormRoot, FormField, Button, Dialog, InputText, Message, ProgressBar],
  templateUrl: './restore-dialog.html',
  styleUrl: './restore-dialog.css',
})
export class RestoreDialog {
  protected readonly text = { running: $localize`Restauration en cours`, confirm: $localize`Restaurer cette sauvegarde ?` };

  protected readonly dateTimeFormat = DATE_TIME_FORMAT;
  private readonly api = inject(SettingsApi);
  private readonly auth = inject(AuthService);

  /** Sauvegarde à restaurer ; la fenêtre est ouverte tant qu'elle est définie. */
  readonly backup = model<BackupDto | null>(null);
  /** Nom de la base, à recopier. */
  readonly databaseName = input.required<string>();
  /** Restauration terminée en échec : la liste des sauvegardes est à relire. */
  readonly finished = output<void>();

  protected readonly visible = computed(() => this.backup() !== null);
  protected readonly running = signal(false);
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly status = signal<RestoreStatusDto | null>(null);
  protected readonly stepClasses = STEP_CLASSES;
  protected readonly barTokens = { root: { height: '0.375rem' } };
  /** Dernière étape atteinte avant un éventuel retour en arrière (celle qui a échoué). */
  private readonly lastStep = signal<RestoreStep>('safety_backup');
  protected readonly stepIndex = computed(() => RESTORE_STEPS.indexOf(this.lastStep()));
  protected readonly rollingBack = computed(() => this.status()?.step === 'rollback');
  /** Étapes affichées ; en cas d'échec, l'étape en cause passe en échec et le retour en arrière s'ajoute. */
  protected readonly steps = computed<ProgressStep[]>(() => {
    const current = this.stepIndex();
    const steps = STEP_LABELS.map((label, i): ProgressStep => {
      const state = i < current ? 'done' : i === current ? (this.rollingBack() ? 'failed' : 'active') : 'todo';
      return { value: i + 1, label, state, stateText: STATE_TEXT[state] };
    });
    if (this.rollingBack()) steps.push({ value: steps.length + 1, label: $localize`Retour à l’état d’avant la restauration`, state: 'active', stateText: STATE_TEXT.active });
    return steps;
  });
  /** Étape en cours, annoncée aux lecteurs d'écran. */
  protected readonly currentStep = computed(() => this.steps().find((step) => step.state === 'active')?.label ?? '');
  /** Avancement de la barre : milieu de l'étape en cours. */
  protected readonly percent = computed(() => Math.round(((this.stepIndex() + 0.5) / STEP_LABELS.length) * 100));

  private readonly model = signal({ confirm: '' });
  protected readonly confirmForm = form(
    this.model,
    (path) => {
      maxLength(path.confirm, 128);
    },
    { submission: { action: () => this.submit() } },
  );
  /** Le nom recopié correspond : le bouton « Restaurer » devient actif. */
  protected readonly matches = computed(() => this.model().confirm.trim() === this.databaseName());

  constructor() {
    pollWhileVisible(() => {
      if (this.running()) void this.poll();
    }, RESTORE_POLL_MS);
  }

  protected close(): void {
    if (this.running()) return;
    this.model.set({ confirm: '' });
    this.error.set(null);
    this.backup.set(null);
  }

  private async submit(): Promise<void> {
    const backup = this.backup();
    if (!backup || !this.matches() || this.submitting()) return;
    this.error.set(null);
    this.submitting.set(true);
    try {
      await this.api.restoreBackup(backup.id, { confirm: this.model().confirm.trim() });
      this.status.set(null);
      this.lastStep.set('safety_backup');
      this.running.set(true);
    } catch (error) {
      this.error.set(apiErrorMessage(error));
    } finally {
      this.submitting.set(false);
    }
  }

  /** Lit l'avancement ; une erreur passagère (réseau) est ignorée, l'appel suivant reprendra. */
  private async poll(): Promise<void> {
    let restore: RestoreStatusDto | null;
    try {
      restore = (await this.api.maintenance()).restore;
    } catch {
      return;
    }
    if (!this.running() || !restore) return;
    this.status.set(restore);
    if (restore.step && restore.step !== 'rollback') this.lastStep.set(restore.step);
    if (restore.state === 'succeeded') {
      this.running.set(false);
      this.backup.set(null);
      await this.auth.restored(restore.backupCreatedAt);
    } else if (restore.state === 'failed') {
      this.running.set(false);
      this.close();
      this.finished.emit();
    }
  }
}
