import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, computed, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { UnwatchedMediaDto, UnwatchedMediaResponse, UnwatchedSort } from '@contracts';
import { Card } from '@openng/optimus-ui/card';
import { Paginator } from '@openng/optimus-ui/paginator';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { Select } from '@openng/optimus-ui/select';
import { SelectButton } from '@openng/optimus-ui/selectbutton';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { TableModule } from '@openng/optimus-ui/table';
import type { PaginatorState } from '@openng/optimus-ui/types/paginator';
import { apiErrorMessage, apiUrl } from '../../../core/api/api';
import { itemImageUrl } from '../../../core/api/stats-query';
import { countLabel } from '../../../core/i18n/plural';
import { stackedLayout } from '../../../core/responsive/media-query';
import { PHONE_BUTTONS_PT } from '../../../core/responsive/phone-buttons';
import { storedSignal } from '../../../core/storage/stored-signal';
import { mediaRoute } from '../../../shared/media-route';
import { formatBytes, formatCount } from '../../../shared/pipes/format';
import { RelativeTimePipe } from '../../../shared/pipes/format.pipes';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';
import { LibraryPicker, readStoredLibrary } from '../../../shared/ui/library-picker/library-picker';
import { PercentRing } from '../../../shared/ui/percent-ring/percent-ring';
import { Poster } from '../../../shared/ui/poster/poster';
import { SelectionPill } from '../../../shared/ui/selection-pill/selection-pill';

export const UNWATCHED_PAGE_SIZE = 25;

const SORTS: ReadonlySet<string> = new Set<UnwatchedSort>(['title', 'added', 'lastWatched', 'size']);

/** « 2011 · 6 saisons » pour une série, « 2019 · Film » pour un film ; ce qui est inconnu est omis. */
export function unwatchedDetails(entry: Pick<UnwatchedMediaDto, 'media' | 'seasonCount'>): string {
  const kind =
    entry.media.type === 'Movie'
      ? $localize`Film`
      : entry.seasonCount
        ? countLabel(entry.seasonCount, { one: $localize`saison`, other: $localize`saisons` })
        : $localize`Série`;
  return [entry.media.productionYear, kind].filter(Boolean).join(' · ');
}

/**
 * Page « Médias non regardés » : films et séries que personne n'a regardés, ou plus depuis un certain
 * temps, les plus gros d'abord, avec la place occupée. Consultation seule. Filtres, tri et pages sont
 * servis par l'API ; les filtres sont mémorisés dans le navigateur. Sur téléphone et tablette, une liste
 * remplace le tableau.
 */
@Component({
  selector: 'app-unwatched-page',
  imports: [
    DatePipe, NgTemplateOutlet, FormsModule, RouterLink, Card, Paginator, ProgressBar, Select, SelectButton, Skeleton, TableModule,
    EmptyState, LibraryPicker, PercentRing, Poster, RelativeTimePipe, SelectionPill,
  ],
  templateUrl: './unwatched-page.html',
  styleUrl: './unwatched-page.css',
})
export class UnwatchedPage {
  protected readonly libraryKey = 'jfs-unwatched-library';
  protected readonly pageSize = UNWATCHED_PAGE_SIZE;
  protected readonly stacked = stackedLayout();
  protected readonly bytes = formatBytes;
  protected readonly count = formatCount;
  protected readonly details = unwatchedDetails;
  protected readonly route = mediaRoute;
  protected readonly barTokens = { root: { height: '0.3125rem' } };
  /** Téléphone : les boutons du type se partagent la largeur. */
  protected readonly phoneButtons = PHONE_BUTTONS_PT;

  /** Mois sans visionnage ; `0` : jamais regardé. */
  protected readonly unwatchedMonths = storedSignal('jfs-unwatched-since', ['0', '6', '12', '24', '36'], '0');
  protected readonly type = storedSignal('jfs-unwatched-type', ['all', 'Movie', 'Series'], 'all');
  /** Mois écoulés au moins depuis l'ajout ; `0` : peu importe. */
  protected readonly addedMonths = storedSignal('jfs-unwatched-added', ['0', '1', '3', '6', '12'], '3');
  protected readonly library = signal<string | null>(readStoredLibrary(this.libraryKey));
  protected readonly sortField = signal<UnwatchedSort>('size');
  protected readonly sortOrder = signal<1 | -1>(-1);

  protected readonly unwatchedOptions = [
    { label: $localize`Jamais regardés`, value: '0' },
    { label: $localize`Plus vus depuis 6 mois`, value: '6' },
    { label: $localize`Plus vus depuis 1 an`, value: '12' },
    { label: $localize`Plus vus depuis 2 ans`, value: '24' },
    { label: $localize`Plus vus depuis 3 ans`, value: '36' },
  ];
  protected readonly typeOptions = [
    { label: $localize`Tous`, value: 'all' },
    { label: $localize`Films`, value: 'Movie' },
    { label: $localize`Séries`, value: 'Series' },
  ];
  protected readonly addedOptions = [
    { label: $localize`Ajoutés à toute date`, value: '0' },
    { label: $localize`Ajoutés depuis plus de 1 mois`, value: '1' },
    { label: $localize`Ajoutés depuis plus de 3 mois`, value: '3' },
    { label: $localize`Ajoutés depuis plus de 6 mois`, value: '6' },
    { label: $localize`Ajoutés depuis plus de 1 an`, value: '12' },
  ];
  /** Tri de la liste (téléphone et tablette), à la place des en-têtes de colonnes. */
  protected readonly sortOptions: { label: string; value: UnwatchedSort }[] = [
    { label: $localize`Les plus gros`, value: 'size' },
    { label: $localize`Les plus anciens`, value: 'added' },
    { label: $localize`Dernier visionnage`, value: 'lastWatched' },
    { label: $localize`Titre`, value: 'title' },
  ];

  /** Premier média de la page : revient à 0 dès qu'un filtre ou le tri change. */
  protected readonly first = linkedSignal<unknown, number>({
    source: () => [this.unwatchedMonths(), this.type(), this.addedMonths(), this.library(), this.sortField(), this.sortOrder()],
    computation: () => 0,
  });

  protected readonly media = httpResource<UnwatchedMediaResponse>(() => {
    const library = this.library();
    const type = this.type();
    return {
      url: apiUrl('items/unwatched'),
      params: {
        unwatchedMonths: this.unwatchedMonths(),
        addedMonths: this.addedMonths(),
        ...(type === 'all' ? {} : { type }),
        ...(library === null ? {} : { libraryId: library }),
        sort: this.sortField(),
        order: this.sortOrder() === 1 ? 'asc' : 'desc',
        limit: UNWATCHED_PAGE_SIZE,
        offset: this.first(),
      },
    };
  });

  /** Dernière réponse reçue, gardée pendant le chargement suivant : la page ne clignote pas à chaque filtre. */
  private readonly response = linkedSignal<UnwatchedMediaResponse | null, UnwatchedMediaResponse | null>({
    source: () => (this.media.hasValue() ? this.media.value() : null),
    computation: (value, previous) => value ?? previous?.value ?? null,
  });
  protected readonly loading = computed(() => this.media.isLoading() && this.response() === null);
  /** Première lecture en échec : rien à montrer. */
  protected readonly error = computed(() => (this.media.error() && this.response() === null ? apiErrorMessage(this.media.error()) : null));
  protected readonly items = computed(() => this.response()?.items ?? []);
  protected readonly total = computed(() => this.response()?.total ?? 0);
  protected readonly summary = computed(() => this.response()?.summary ?? null);
  protected readonly countText = computed(() => (this.response() === null ? '' : countLabel(this.total(), { one: $localize`média`, other: $localize`médias` })));
  /** Part de la place occupée par la liste, en pour cent arrondi. */
  protected readonly percent = computed(() => {
    const summary = this.summary();
    return summary && summary.scopeSizeBytes > 0 ? Math.round((summary.sizeBytes / summary.scopeSizeBytes) * 100) : 0;
  });
  protected readonly ringLabel = computed(() => $localize`${this.percent()}:percent: % de la place occupée`);

  /** Longueur de la barre d'une taille, comparée au plus gros média de la liste. */
  protected share(entry: UnwatchedMediaDto): number {
    const largest = this.summary()?.largestSizeBytes ?? 0;
    return largest > 0 ? Math.round(((entry.sizeBytes ?? 0) / largest) * 100) : 0;
  }

  protected imageUrl(entry: UnwatchedMediaDto): string {
    return itemImageUrl(entry.media.id, entry.media.primaryImageTag, 96);
  }

  /** En-tête de colonne touché. */
  protected sorted(event: { sortField?: unknown; sortOrder?: number | null }): void {
    if (typeof event.sortField !== 'string' || !SORTS.has(event.sortField)) return;
    this.sortField.set(event.sortField as UnwatchedSort);
    this.sortOrder.set(event.sortOrder === 1 ? 1 : -1);
  }

  protected sortBy(field: UnwatchedSort): void {
    this.sortField.set(field);
    this.sortOrder.set(field === 'size' ? -1 : 1);
  }

  protected changePage(event: PaginatorState): void {
    this.first.set(event.first ?? 0);
  }
}
