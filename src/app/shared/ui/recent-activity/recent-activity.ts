import { Component, computed, inject, input, signal } from '@angular/core';
import type { HistoryWatchDto, PlaybackSessionDto } from '@contracts';
import type { MenuItem } from '@openng/optimus-ui/api';
import { ButtonDirective, ButtonIcon } from '@openng/optimus-ui/button';
import { DataView } from '@openng/optimus-ui/dataview';
import { Menu } from '@openng/optimus-ui/menu';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { Tag } from '@openng/optimus-ui/tag';
import { itemImageUrl } from '../../../core/api/stats-query';
import { SessionActions } from '../../../core/history/session-actions';
import type { RecentWatch } from '../../../interfaces/recent-watch';
import { sessionEpisodeLabel, sessionTitle } from '../../pipes/format';
import { DurationPipe, RelativeTimePipe } from '../../pipes/format.pipes';
import { Poster } from '../poster/poster';
import { WatchDialog } from '../watch-dialog/watch-dialog';

/**
 * Dernières lectures en p-dataview, un visionnage par ligne (reprises regroupées, comme dans les
 * statistiques et l'historique), du plus récent au plus ancien. Les pages les demandent à
 * `/history/watches` sans les lectures courtes. Le menu ⋮ de chaque ligne masque ou supprime le
 * visionnage (toutes ses lectures) ; les pages se rechargent ensuite (`reloadOnSessionChanges`).
 * Un clic sur le reste de la ligne ouvre le détail du visionnage dans une boîte (`app-watch-dialog`).
 */
@Component({
  selector: 'app-recent-activity',
  imports: [ButtonDirective, ButtonIcon, DataView, Menu, Poster, Skeleton, Tag, WatchDialog, DurationPipe, RelativeTimePipe],
  templateUrl: './recent-activity.html',
  styleUrl: './recent-activity.css',
})
export class RecentActivity {
  protected readonly text = { paused: $localize`En pause`, playing: $localize`En cours` };
  private readonly actions = inject(SessionActions);
  readonly watches = input<readonly HistoryWatchDto[]>([]);
  readonly loading = input(false);
  /** Nom de l'utilisateur dans chaque ligne (inutile sur la fiche d'un utilisateur). */
  readonly showUser = input(true);
  /**
   * Affiche et titre du média dans chaque ligne (inutile quand toutes les lignes portent sur le même
   * média, comme les visionnages d'un épisode) : sans eux, la ligne commence par l'utilisateur.
   */
  readonly showMedia = input(true);
  readonly emptyMessage = input($localize`Aucune lecture enregistrée pour l’instant.`);

  /** Tableau modifiable pour p-dataview (son entrée `value` n'accepte pas de tableau en lecture seule). */
  protected readonly rows = computed<RecentWatch[]>(() =>
    this.watches().map((watch) => {
      const first = watch.sessions[0]!;
      const clients = new Set(watch.sessions.map((session) => session.client));
      return {
        key: watch.key,
        first,
        watchedAt: watch.watchedAt,
        playDurationMs: watch.playDurationMs,
        sessionCount: watch.sessions.length,
        client: clients.size === 1 ? first.client : null,
        state: watch.sessions[watch.sessions.length - 1]!.state,
        sessions: watch.sessions,
      };
    }),
  );

  /** Visionnage affiché dans la boîte de détail (`null` : fermée). */
  protected readonly selected = signal<HistoryWatchDto | null>(null);
  /** Ligne survolée : son affiche s'éclaircit et zoome (entrée `highlighted`). */
  protected readonly hovered = signal<string | null>(null);

  protected open(row: RecentWatch): void {
    this.selected.set(this.watches().find((watch) => watch.key === row.key) ?? null);
  }

  /** Actions du visionnage dont le menu est ouvert. */
  protected readonly menuItems = signal<MenuItem[]>([]);
  /** Visionnage dont le menu est ouvert (`aria-expanded` de son bouton). */
  protected readonly openKey = signal<string | null>(null);
  private pendingKey: string | null = null;

  protected openMenu(event: Event, watch: RecentWatch, menu: Menu): void {
    this.menuItems.set(this.actions.menuItems(watch.sessions, $localize`de « ${this.title(watch.first)}:title: » (${watch.first.user.name}:user:)`));
    this.pendingKey = watch.key;
    menu.toggle(event);
  }

  protected menuShown(): void {
    this.openKey.set(this.pendingKey);
  }

  protected menuHidden(): void {
    this.openKey.set(null);
  }

  protected menuLabel(watch: RecentWatch): string {
    return $localize`Actions sur la lecture de ${this.title(watch.first)}:title: par ${watch.first.user.name}:user:`;
  }

  protected title(session: PlaybackSessionDto): string {
    return sessionTitle(session);
  }

  protected episode(session: PlaybackSessionDto): string {
    return sessionEpisodeLabel(session);
  }

  protected imageUrl(session: PlaybackSessionDto): string {
    return itemImageUrl(session.series?.id ?? session.item.id, null, 80);
  }
}
