import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { LiveSessionDto } from '@contracts';
import { ButtonDirective, ButtonIcon } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { TableModule } from '@openng/optimus-ui/table';
import { Tag } from '@openng/optimus-ui/tag';
import type { LiveSessionRow } from '../../../interfaces/live-session-row';
import { Poster } from '../../../shared/ui/poster/poster';
import { PlayingBars } from '../playing-bars/playing-bars';
import { UserAvatar } from '../../../shared/ui/user-avatar/user-avatar';
import { LiveSessionDetails } from '../live-session-details/live-session-details';
import { liveRow } from '../live-row';

/**
 * Tableau des lectures en cours : une ligne par lecture (média, utilisateur, progression, méthode),
 * dépliable pour son détail. Les lignes dépliées le restent d'une actualisation à l'autre (clé :
 * identifiant de la session Jellyfin).
 */
@Component({
  selector: 'app-live-sessions-table',
  imports: [RouterLink, ButtonDirective, ButtonIcon, Card, ProgressBar, TableModule, Tag, Poster, UserAvatar, LiveSessionDetails, PlayingBars],
  templateUrl: './live-sessions-table.html',
  styleUrl: './live-sessions-table.css',
})
export class LiveSessionsTable {
  readonly sessions = input.required<LiveSessionDto[]>();

  protected readonly rows = computed(() => this.sessions().map(liveRow));
  /** Fond du tableau : celui de la carte. */
  protected readonly tableTokens = { header: { background: 'transparent' }, headerCell: { background: 'transparent' }, row: { background: 'transparent' } };
  protected readonly barTokens = { root: { height: '0.375rem' } };
  /** Lecture en pause : barre grise, comme dans la liste du téléphone. */
  protected readonly pausedBarTokens = { root: { height: '0.375rem' }, value: { background: '{surface.400}' } };
  /**
   * Lignes suivies par leur session Jellyfin : chaque actualisation apporte des objets neufs, qui
   * recréeraient sinon chaque ligne (et rechargeraient son affiche) toutes les 3 s.
   */
  protected readonly trackRow = (_index: number, row: LiveSessionRow) => row.session.jellyfinSessionId;

  protected toggleLabel(row: LiveSessionRow, expanded: boolean): string {
    return `${expanded ? 'Masquer' : 'Afficher'} le détail de ${row.title}${row.session.user.name ? ` (${row.session.user.name})` : ''}`;
  }
}
