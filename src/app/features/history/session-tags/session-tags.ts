import { Component, computed, input } from '@angular/core';
import type { PlaybackSessionDto } from '@contracts';
import { Tag } from '@openng/optimus-ui/tag';

type Severity = 'success' | 'info' | 'warn' | 'secondary' | 'danger' | 'contrast';

/** Étiquettes d'une session : masquée, en cours, interrompue, courte (non comptée), estimée, trou de suivi. */
export function sessionTags(
  session: Pick<PlaybackSessionDto, 'state' | 'counted' | 'isEstimated' | 'hasGap' | 'hiddenAt'>,
): { label: string; severity: Severity; title: string }[] {
  const tags: { label: string; severity: Severity; title: string }[] = [];
  if (session.hiddenAt !== null) tags.push({ label: $localize`Masquée`, severity: 'contrast', title: $localize`Lecture masquée : hors statistiques, cachée par défaut dans l’historique` });
  if (session.state === 'active') tags.push({ label: $localize`En cours`, severity: 'success', title: $localize`Lecture en cours` });
  if (session.state === 'paused') tags.push({ label: $localize`En pause`, severity: 'warn', title: $localize`Lecture en pause` });
  if (session.state === 'interrupted') tags.push({ label: $localize`Interrompue`, severity: 'warn', title: $localize`Contact perdu avec Jellyfin avant la fin` });
  if (session.counted === false) tags.push({ label: $localize`Courte`, severity: 'secondary', title: $localize`Lecture trop courte : non comptée dans les statistiques` });
  if (session.isEstimated) tags.push({ label: $localize`Estimée`, severity: 'info', title: $localize`Valeurs estimées (import Jellystat ou rattrapage)` });
  if (session.hasGap) tags.push({ label: $localize`Incomplète`, severity: 'secondary', title: $localize`Une partie de la lecture n’a pas pu être suivie` });
  return tags;
}

@Component({
  selector: 'app-session-tags',
  imports: [Tag],
  templateUrl: './session-tags.html',
  styleUrl: './session-tags.css',
})
export class SessionTags {
  readonly session = input.required<PlaybackSessionDto>();
  protected readonly tags = computed(() => sessionTags(this.session()));
}
