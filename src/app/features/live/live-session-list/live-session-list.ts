import { Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { LiveSessionDto } from '@contracts';
import { Card } from '@openng/optimus-ui/card';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { Tag } from '@openng/optimus-ui/tag';
import { Poster } from '../../../shared/ui/poster/poster';
import { PlayingBars } from '../playing-bars/playing-bars';
import { UserAvatar } from '../../../shared/ui/user-avatar/user-avatar';
import { liveRow } from '../live-row';
import { LiveSessionDetails } from '../live-session-details/live-session-details';
import { PercentLabelPipe } from '../../../shared/pipes/format.pipes';

/**
 * Lectures en cours sur téléphone et tablette : une ligne par lecture (affiche, titre, utilisateur,
 * appareil, progression, méthode). Toucher une ligne déplie son détail et les liens vers les fiches. Les
 * lignes dépliées le restent d'une actualisation à l'autre (clé : identifiant de la session Jellyfin).
 */
@Component({
  selector: 'app-live-session-list',
  imports: [PercentLabelPipe, RouterLink, Card, ProgressBar, Tag, Poster, UserAvatar, LiveSessionDetails, PlayingBars],
  templateUrl: './live-session-list.html',
  styleUrl: './live-session-list.css',
})
export class LiveSessionList {
  protected readonly text = { paused: $localize`En pause`, playing: $localize`Lecture`, user: $localize`Utilisateur` };
  readonly sessions = input.required<LiveSessionDto[]>();

  protected readonly rows = computed(() => this.sessions().map(liveRow));
  protected readonly opened = signal<ReadonlySet<string>>(new Set());
  protected readonly barTokens = { root: { height: '0.375rem' } };
  /** Lecture en pause : barre grise, comme les visionnages non terminés de l'historique. */
  protected readonly pausedBarTokens = { root: { height: '0.375rem' }, value: { background: '{surface.400}' } };

  protected toggle(id: string): void {
    this.opened.update((opened) => {
      const next = new Set(opened);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
}
