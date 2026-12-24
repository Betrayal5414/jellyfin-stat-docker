import { countLabel } from '../../../core/i18n/plural';
import { HttpContext, httpResource } from '@angular/common/http';
import { Component, computed } from '@angular/core';
import type { LiveSessionsResponse } from '@contracts';
import { Message } from '@openng/optimus-ui/message';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { SILENT_ERRORS, apiUrl, realtimeDetail } from '../../../core/api/api';
import { pollWhileVisible } from '../../../core/polling/poll-while-visible';
import { stackedLayout } from '../../../core/responsive/media-query';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';
import { LiveSessionList } from '../live-session-list/live-session-list';
import { LiveSessionsTable } from '../live-sessions-table/live-sessions-table';

/** Intervalle de rafraîchissement (décision D3 : polling HTTP toutes les 3 s). */
export const LIVE_REFRESH_MS = 3000;


/**
 * Page « En direct » : lectures en cours, actualisées toutes les 3 s tant que l'onglet est visible.
 * Les erreurs ne déclenchent pas de notification (elles se répéteraient toutes les 3 s) : la page
 * affiche un message et réessaie d'elle-même.
 */
@Component({
  selector: 'app-live-page',
  imports: [EmptyState, LiveSessionList, LiveSessionsTable, Message, Skeleton],
  templateUrl: './live-page.html',
  styleUrl: './live-page.css',
})
export class LivePage {
  protected readonly loadingText = $localize`Chargement des lectures en cours…`;
  protected readonly live = httpResource<LiveSessionsResponse>(() => ({
    url: apiUrl('live/sessions'),
    context: new HttpContext().set(SILENT_ERRORS, true),
  }));
  protected readonly polling = pollWhileVisible(() => this.live.reload(), LIVE_REFRESH_MS);

  /** Téléphone et tablette : une liste (`app-live-session-list`) remplace le tableau. */
  protected readonly stacked = stackedLayout();
  protected readonly sessions = computed(() => (this.live.hasValue() ? this.live.value().sessions : []));
  protected readonly realtime = computed(() => (this.live.hasValue() ? this.live.value().realtime : null));
  protected readonly firstLoad = computed(() => this.live.isLoading() && !this.live.hasValue());
  protected readonly failed = computed(() => this.live.status() === 'error');
  protected readonly summary = computed(() => {
    const count = this.sessions().length;
    return count === 0 ? $localize`Aucune lecture en cours` : countLabel(count, { one: $localize`lecture en cours`, other: $localize`lectures en cours` });
  });
  /** Suivi en temps réel inactif ou en mode de secours : la liste peut être incomplète. */
  protected readonly trackingWarning = computed(() => {
    const realtime = this.realtime();
    if (!realtime) return null;
    if (!realtime.connected || realtime.mode === 'idle') {
      // Le détail finit souvent par un point : la phrase en ajoute un.
      const detail = realtimeDetail(realtime)?.replace(/\.$/, '');
      return detail
        ? $localize`Le suivi en temps réel est inactif : ${detail}:detail:. Les lectures affichées peuvent être incomplètes.`
        : $localize`Le suivi en temps réel est inactif. Les lectures affichées peuvent être incomplètes.`;
    }
    return null;
  });
}
