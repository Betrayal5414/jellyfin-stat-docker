import { DOCUMENT } from '@angular/common';
import { Component, inject, input } from '@angular/core';
import { MessageService } from '@openng/optimus-ui/api';
import { Button } from '@openng/optimus-ui/button';
import { APP_NAME } from '../../../layout/navigation';

/** Nom du fichier téléchargé. */
export const RECOVERY_PHRASE_FILE = $localize`jellyfin-stat-phrase-de-secours.txt`;

/** Contenu du fichier : quelques lignes d'explication, puis la phrase sur une ligne et les mots numérotés. */
export function recoveryPhraseText(words: readonly string[]): string {
  return [
    $localize`${APP_NAME}:app: : phrase de secours`,
    '',
    $localize`Mot de passe oublié ? Page de connexion → « Mot de passe oublié ? », puis saisissez ces 12 mots dans l’ordre.`,
    $localize`La phrase reste valable après usage. Une nouvelle phrase (Paramètres → Compte) remplace celle-ci.`,
    '',
    words.join(' '),
    '',
    ...words.map((word, index) => `${String(index + 1).padStart(2, ' ')}. ${word}`),
    '',
  ].join('\n');
}

/**
 * Phrase de secours montrée une seule fois (assistant de premier lancement, Paramètres → Compte) :
 * 12 mots numérotés, avec de quoi la garder (copie dans le presse-papiers et fichier texte).
 */
@Component({
  selector: 'app-recovery-phrase',
  imports: [Button],
  templateUrl: './recovery-phrase.html',
  styleUrl: './recovery-phrase.css',
})
export class RecoveryPhrase {
  private readonly document = inject(DOCUMENT);
  private readonly messages = inject(MessageService);

  /** Les 12 mots, dans l'ordre. */
  readonly words = input.required<readonly string[]>();

  protected async copy(): Promise<void> {
    try {
      await this.document.defaultView?.navigator.clipboard.writeText(this.words().join(' '));
      this.messages.add({ severity: 'success', summary: $localize`Phrase copiée`, detail: $localize`Collez-la dans votre gestionnaire de mots de passe.`, life: 4000 });
    } catch {
      this.messages.add({ severity: 'warn', summary: $localize`Copie impossible`, detail: $localize`Téléchargez le fichier, ou recopiez les mots.`, life: 6000 });
    }
  }

  protected download(): void {
    const url = URL.createObjectURL(new Blob([recoveryPhraseText(this.words())], { type: 'text/plain;charset=utf-8' }));
    const link = this.document.createElement('a');
    link.href = url;
    link.download = RECOVERY_PHRASE_FILE;
    link.click();
    URL.revokeObjectURL(url);
  }
}
