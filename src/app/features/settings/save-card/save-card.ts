import { Component, input, output } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import type { SaveState } from '../../../interfaces/save-state';

/**
 * Carte d'enregistrement d'un onglet de paramètres : voyant coloré, état et détail des modifications,
 * « Annuler » et « Enregistrer » (ou « Réessayer »), barre animée pendant le travail.
 */
@Component({
  selector: 'app-save-card',
  imports: [Button, ProgressBar],
  templateUrl: './save-card.html',
  styleUrl: './save-card.css',
})
export class SaveCard {
  protected readonly text = { retry: $localize`Réessayer`, save: $localize`Enregistrer` };

  readonly state = input.required<SaveState>();
  readonly title = input.required<string>();
  readonly detail = input.required<string>();
  readonly canSave = input(false);
  /** Dans un formulaire : le bouton l'envoie (`ngSubmit`), `saved` n'est pas nécessaire. */
  readonly submit = input(false);
  readonly saved = output<void>();
  readonly cancelled = output<void>();

  /** Barre fine, en bleu (travail en cours) quelle que soit la couleur d'accentuation. */
  protected readonly progressTokens = { root: { height: '0.25rem' }, value: { background: '{blue.500}' } };
}
