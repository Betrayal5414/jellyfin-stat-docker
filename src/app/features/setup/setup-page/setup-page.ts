import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { Message } from '@openng/optimus-ui/message';
import { SetupState } from '../../../core/setup/setup-state';
import { APP_NAME } from '../../../layout/navigation';
import { Logo } from '../../../shared/ui/logo/logo';
import { ThemeToggle } from '../../../layout/theme-toggle/theme-toggle';
import { ProgressSteps } from '../../../shared/ui/progress-steps/progress-steps';
import { SetupAccountForm } from '../setup-account-form/setup-account-form';
import { SetupHistoryImport } from '../setup-history-import/setup-history-import';
import { SetupJellyfinForm } from '../setup-jellyfin-form/setup-jellyfin-form';
import { SetupRecoveryPhrase } from '../setup-recovery-phrase/setup-recovery-phrase';

/**
 * Assistant de premier lancement : 1) création du compte de l'application (avec le code de
 * configuration écrit dans les journaux du backend), 2) phrase de secours du compte, montrée une
 * seule fois, 3) adresse et clé API de Jellyfin, 4) reprise facultative de l'historique d'une autre
 * installation (sauvegarde SQL). Après un rechargement de la page, la phrase n'est plus connue :
 * l'assistant reprend à l'étape Jellyfin, ou à la reprise si Jellyfin est déjà relié.
 * L'indicateur d'étapes (stepper Optimus, `app-progress-steps`) est en affichage seul : on avance en
 * terminant chaque étape.
 */
@Component({
  selector: 'app-setup-page',
  imports: [
    Logo,
    Button,
    Card,
    Message,
    ProgressSteps,
    ThemeToggle,
    SetupAccountForm,
    SetupRecoveryPhrase,
    SetupJellyfinForm,
    SetupHistoryImport,
  ],
  templateUrl: './setup-page.html',
  styleUrl: './setup-page.css',
})
export class SetupPage {
  private readonly setup = inject(SetupState);
  private readonly router = inject(Router);

  protected readonly appName = APP_NAME;
  protected readonly status = this.setup.status;
  protected readonly retrying = signal(false);
  protected readonly recoveryPhrase = this.setup.recoveryPhrase;
  protected readonly steps = [$localize`Compte`, $localize`Phrase de secours`, 'Jellyfin', $localize`Import`];
  /** Étape Jellyfin passée (mode démonstration) pendant cette visite. */
  private readonly jellyfinSkipped = signal(false);
  protected readonly step = computed(() => {
    const status = this.status();
    if (!status?.accountCreated) return 0;
    if (this.recoveryPhrase()) return 1;
    return status.jellyfinConfigured || this.jellyfinSkipped() ? 3 : 2;
  });

  /** Phrase notée : étape Jellyfin. */
  protected phraseNoted(): void {
    this.recoveryPhrase.set(null);
  }

  /** Jellyfin relié (ou étape passée) : reprise de l'historique si elle est proposée, sinon l'application. */
  protected async jellyfinDone(): Promise<void> {
    this.jellyfinSkipped.set(true);
    if (!this.status()?.historyImportPending) await this.finish();
  }

  protected async retry(): Promise<void> {
    this.retrying.set(true);
    try {
      await this.setup.reload();
    } finally {
      this.retrying.set(false);
    }
  }

  protected async finish(): Promise<void> {
    await this.router.navigateByUrl('/');
  }
}
