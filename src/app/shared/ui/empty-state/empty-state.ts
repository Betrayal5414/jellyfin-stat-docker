import { Component, input } from '@angular/core';
import { Card } from '@openng/optimus-ui/card';

/** État vide ou information, sur une carte Optimus : icône, titre, message, actions éventuelles (contenu projeté). */
@Component({
  selector: 'app-empty-state',
  imports: [Card],
  templateUrl: './empty-state.html',
  styleUrl: './empty-state.css',
})
export class EmptyState {
  readonly icon = input('ti ti-mood-empty');
  readonly title = input.required<string>();
  readonly message = input<string>();
}
