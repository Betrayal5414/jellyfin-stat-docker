import { DOCUMENT, DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormField, FormRoot, form, maxLength, pattern, required } from '@angular/forms/signals';
import type { UpdateInstallDto, UpdateInstallState, UpdateStatusResponse, UpdatesUnavailableReason } from '@contracts';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { Dialog } from '@openng/optimus-ui/dialog';
import { FloatLabel } from '@openng/optimus-ui/floatlabel';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Message } from '@openng/optimus-ui/message';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { apiErrorCode, apiErrorMessage, translatedMessage } from '../../../core/api/api';
import { UpdatesService } from '../../../core/updates/updates.service';
import { ReleaseNotes } from '../../../shared/ui/release-notes/release-notes';
import { DATE_TIME_FORMAT } from '../../../shared/pipes/format';

/** Pourquoi l'installation depuis l'interface manque. Docker : rien à expliquer, la commande suffit. */
export const UNAVAILABLE_LABELS: Record<UpdatesUnavailableReason, string | null> = {
  not_production: $localize`La mise à jour depuis l’interface ne se fait que sur le serveur, en production. La vérification des versions reste possible ici.`,
  demo: $localize`Pas de mise à jour en mode démonstration.`,
  docker: null,
  install_not_found: $localize`Installation introuvable : le dossier qui contient bin/ssh-entry.sh n’a pas été trouvé (variable APP_HOME de .env).`,
  signing_key_missing: $localize`Cette version ne contient pas la clé publique de signature : la mise à jour depuis l’interface est désactivée.`,
};

export const INSTALL_STEPS: Record<Exclude<UpdateInstallState, 'succeeded' | 'failed'>, string> = {
  downloading: $localize`Téléchargement de la version…`,
  verifying: $localize`Vérification de la signature et de l’empreinte…`,
  installing: $localize`Installation : sauvegarde de la base, migrations, redémarrage…`,
};

/** Message à afficher pour un échec de l'installation demandée. */
export function installErrorMessage(error: unknown): string {
  return apiErrorCode(error) === 'INVALID_CURRENT_PASSWORD' ? $localize`Le mot de passe est incorrect.` : apiErrorMessage(error);
}

/** Commande de mise à jour d'une installation Docker. */
export const DOCKER_UPDATE_COMMAND = 'docker compose pull && docker compose up -d';

/** Pendant une installation, l'état est relu à ce rythme (le serveur redémarre en chemin). */
const INSTALL_POLL_MS = 3_000;

/**
 * Mises à jour (Paramètres → À propos, phase 27) : version en service et dernière version publiée,
 * notes de la nouvelle version, installation après confirmation du mot de passe, suivie jusqu'au
 * redémarrage ; dépôt GitHub et jeton (jamais réaffiché).
 */
@Component({
  selector: 'app-update-settings',
  imports: [DatePipe, FormRoot, FormField, Button, Card, Dialog, FloatLabel, InputText, Message, ProgressBar, Skeleton, ReleaseNotes],
  templateUrl: './update-settings.html',
  styleUrl: './update-settings.css',
})
export class UpdateSettings {
  protected readonly text = { tokenKept: $localize`Un jeton est enregistré : laisser vide pour le garder.`, tokenFormat: $localize`Commence par github_pat_.` };

  protected updateLabel(version: string): string {
    return $localize`Mettre à jour vers ${version}:version:`;
  }

  protected readonly dateTimeFormat = DATE_TIME_FORMAT;
  private readonly updates = inject(UpdatesService);
  private readonly document = inject(DOCUMENT);

  protected readonly status = this.updates.status;
  protected readonly loaded = signal(false);
  protected readonly barTokens = { root: { height: '0.375rem' } };

  protected readonly checking = signal(false);
  protected readonly checkError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly settingsError = signal<string | null>(null);
  protected readonly settingsSaved = signal(false);
  protected readonly dialogOpen = signal(false);
  protected readonly installing = signal(false);
  protected readonly installError = signal<string | null>(null);
  /** Version en service quand l'installation a été lancée : un changement prouve le redémarrage. */
  private readonly versionBefore = signal<string | null>(null);

  protected readonly install = computed(() => this.status()?.install ?? null);

  /** Erreur de la dernière vérification, dans la langue de l'interface. */
  protected lastError(status: UpdateStatusResponse): string | null {
    return status.lastError === null ? null : translatedMessage({ key: status.lastErrorKey, params: status.lastErrorParams, message: status.lastError });
  }

  /** Explication d'une installation, dans la langue de l'interface. */
  protected installMessage(install: UpdateInstallDto): string {
    return install.message === null ? '' : translatedMessage({ key: install.messageKey, params: install.messageParams, message: install.message });
  }
  /** Image Docker : versions vérifiées sans jeton, mise à jour par la commande `docker compose`. */
  protected readonly isDocker = computed(() => this.status()?.unavailableReason === 'docker');
  protected readonly dockerCommand = DOCKER_UPDATE_COMMAND;
  protected readonly unavailableLabel = computed(() => {
    const reason = this.status()?.unavailableReason;
    return reason ? UNAVAILABLE_LABELS[reason] : null;
  });
  protected readonly stepLabel = computed(() => {
    const state = this.install()?.state;
    return state === 'downloading' || state === 'verifying' || state === 'installing' ? INSTALL_STEPS[state] : '';
  });
  protected readonly installRunning = computed(() => {
    const state = this.install()?.state;
    return state === 'downloading' || state === 'verifying' || state === 'installing';
  });
  /** Une installation lancée depuis cette page vient de se terminer avec succès : recharger l'interface. */
  protected readonly reloadNeeded = computed(() => {
    const before = this.versionBefore();
    const status = this.status();
    return before !== null && status !== null && status.currentVersion !== before;
  });

  private readonly settingsModel = signal({ repository: '', token: '' });
  protected readonly settingsForm = form(
    this.settingsModel,
    (path) => {
      // Dépôt à saisir seulement si la version installée ne le connaît pas.
      required(path.repository, { when: ({ state }) => state.touched() && !this.status()?.repositoryDetected });
      pattern(path.repository, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
      maxLength(path.repository, 200);
      maxLength(path.token, 500);
    },
    { submission: { action: () => this.saveSettings() } },
  );

  private readonly passwordModel = signal({ password: '' });
  protected readonly passwordForm = form(
    this.passwordModel,
    (path) => {
      required(path.password, { when: ({ state }) => state.touched() });
      maxLength(path.password, 1024);
    },
    { submission: { action: () => this.startInstall() } },
  );

  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    void this.updates.refresh().then((status) => {
      this.loaded.set(true);
      if (status?.repository) this.settingsModel.set({ repository: status.repository, token: '' });
      if (status && ['downloading', 'verifying', 'installing'].includes(status.install?.state ?? '')) this.poll();
    });
    inject(DestroyRef).onDestroy(() => this.stopPoll());
  }

  protected repositoryInvalid(): boolean {
    const state = this.settingsForm.repository();
    return state.touched() && state.invalid();
  }

  protected passwordInvalid(): boolean {
    const state = this.passwordForm.password();
    return state.touched() && state.invalid();
  }

  protected async checkNow(): Promise<void> {
    this.checkError.set(null);
    this.checking.set(true);
    try {
      await this.updates.check();
    } catch (error) {
      this.checkError.set(apiErrorMessage(error));
    } finally {
      this.checking.set(false);
    }
  }

  private async saveSettings(): Promise<void> {
    this.settingsError.set(null);
    this.settingsSaved.set(false);
    this.saving.set(true);
    try {
      const { repository, token } = this.settingsModel();
      const detected = this.status()?.repositoryDetected ?? false;
      await this.updates.saveSettings({
        ...(detected ? {} : { repository: repository.trim() }),
        ...(token.trim() ? { token: token.trim() } : {}),
      });
      this.settingsModel.update((model) => ({ ...model, token: '' }));
      this.settingsSaved.set(true);
    } catch (error) {
      this.settingsError.set(apiErrorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  protected openDialog(): void {
    this.installError.set(null);
    this.passwordModel.set({ password: '' });
    this.passwordForm().reset();
    this.dialogOpen.set(true);
  }

  private async startInstall(): Promise<void> {
    this.installError.set(null);
    this.installing.set(true);
    try {
      this.versionBefore.set(this.status()?.currentVersion ?? null);
      await this.updates.install(this.passwordModel().password);
      this.passwordModel.set({ password: '' });
      this.dialogOpen.set(false);
      this.poll();
    } catch (error) {
      this.versionBefore.set(null);
      this.installError.set(installErrorMessage(error));
    } finally {
      this.installing.set(false);
    }
  }

  /** Relit l'état pendant l'installation, y compris pendant le redémarrage du serveur (erreurs ignorées). */
  private poll(): void {
    if (this.pollTimer !== null) return;
    this.pollTimer = setInterval(() => {
      void this.updates.refresh().then((status) => {
        if (status && !['downloading', 'verifying', 'installing'].includes(status.install?.state ?? '')) this.stopPoll();
      });
    }, INSTALL_POLL_MS);
  }

  private stopPoll(): void {
    if (this.pollTimer !== null) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  /** La nouvelle version a sa propre interface : la page est rechargée. */
  protected reload(): void {
    this.document.defaultView?.location.reload();
  }

  protected statusLine(status: UpdateStatusResponse): string {
    if (!status.latest) return status.lastCheckAt ? $localize`Aucune version publiée trouvée.` : $localize`Pas encore vérifié.`;
    return status.updateAvailable ? $localize`Version ${status.latest.version}:version: disponible.` : $localize`Vous êtes à jour.`;
  }
}
