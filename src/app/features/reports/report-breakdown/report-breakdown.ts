import { httpResource } from '@angular/common/http';
import { Component, computed, inject, input } from '@angular/core';
import type { SessionBreakdownResponse, StatsOverviewResponse, TopUsersResponse } from '@contracts';
import { Card } from '@openng/optimus-ui/card';
import { apiUrl } from '../../../core/api/api';
import { reportParams } from '../../../core/api/stats-query';
import { ThemeService } from '../../../core/theme/theme.service';
import type { ReportFilters } from '../../../interfaces/report-filters';
import type { ShareEntry } from '../../../interfaces/share-entry';
import { playMethodLabel } from '../../../shared/pipes/format';
import { mediaTypeRank, sessionSources, shareCaption, shareEntries } from '../../../shared/ui/share-list/share-entries';
import { ShareList } from '../../../shared/ui/share-list/share-list';

const MEDIA_TYPE_LABELS: Record<string, string> = { Movie: $localize`Films`, Episode: $localize`Séries`, Other: $localize`Autres` };

/**
 * Onglet « Répartitions » : part de chaque utilisateur, type, bibliothèque, application et méthode
 * de lecture, en temps ou en nombre (réglage de Paramètres → Apparence), sur les
 * filtres de la page.
 */
@Component({
  selector: 'app-report-breakdown',
  imports: [Card, ShareList],
  templateUrl: './report-breakdown.html',
  styleUrl: './report-breakdown.css',
})
export class ReportBreakdown {
  private readonly theme = inject(ThemeService);

  readonly filters = input.required<ReportFilters>();
  /** Vue d'ensemble déjà chargée par la page (types, bibliothèques, totaux). */
  readonly overview = input<StatsOverviewResponse | undefined>();
  readonly loading = input(false);

  /** Mesure des répartitions : réglage de Paramètres → Apparence. */
  private readonly measure = this.theme.shareMeasure;
  protected readonly watchCaption = computed(() => shareCaption(this.measure(), 'visionnage'));
  protected readonly sessionCaption = computed(() => shareCaption(this.measure(), 'lecture'));

  private readonly params = computed(() => reportParams(this.filters()));
  // Tous les utilisateurs et toutes les applications : au-delà de huit, les derniers sont regroupés.
  protected readonly users = httpResource<TopUsersResponse>(() => ({ url: apiUrl('stats/top-users'), params: { ...this.params(), sort: 'duration', limit: 100 } }));
  protected readonly clients = httpResource<SessionBreakdownResponse>(() => ({ url: apiUrl('stats/top-clients'), params: { ...this.params(), limit: 100 } }));
  protected readonly methods = httpResource<SessionBreakdownResponse>(() => ({ url: apiUrl('stats/play-methods'), params: this.params() }));

  protected readonly userEntries = computed<ShareEntry[]>(() =>
    shareEntries(
      (this.users.value()?.items ?? []).map((item) => ({ label: item.user.name, count: item.watchCount, totalPlayMs: item.totalPlayMs })),
      this.measure(),
      'visionnage',
      { fold: true },
    ),
  );
  /** Films et épisodes dans les couleurs des graphiques d'évolution. */
  protected readonly typeEntries = computed<ShareEntry[]>(() =>
    shareEntries(
      [...(this.overview()?.byMediaType ?? [])].sort((a, b) => mediaTypeRank(a.mediaType) - mediaTypeRank(b.mediaType)).map((item) => ({
        label: MEDIA_TYPE_LABELS[item.mediaType] ?? item.mediaType,
        count: item.watchCount,
        totalPlayMs: item.totalPlayMs,
        ...(item.mediaType === 'Movie' || item.mediaType === 'Episode' ? { color: this.theme.chartColors()[item.mediaType] } : {}),
      })),
      this.measure(),
      'visionnage',
      { sort: false },
    ),
  );
  protected readonly libraryEntries = computed<ShareEntry[]>(() =>
    shareEntries(
      (this.overview()?.byLibrary ?? []).map((item) => ({
        label: item.libraryId === null ? $localize`Inconnue` : item.name,
        count: item.watchCount,
        totalPlayMs: item.totalPlayMs,
        ...(item.libraryId === null ? { unknown: true } : {}),
      })),
      this.measure(),
      'visionnage',
      { fold: true },
    ),
  );
  protected readonly clientEntries = computed<ShareEntry[]>(() => shareEntries(sessionSources(this.clients.value()?.items), this.measure(), 'lecture', { fold: true }));
  protected readonly methodEntries = computed<ShareEntry[]>(() => shareEntries(sessionSources(this.methods.value()?.items, playMethodLabel), this.measure(), 'lecture'));
}
