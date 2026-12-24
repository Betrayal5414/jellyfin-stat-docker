import { DOCUMENT, DatePipe, NgTemplateOutlet, ViewportScroller, formatDate } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, ElementRef, LOCALE_ID, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { HistoryFiltersResponse, HistoryWatchDto, HistoryWatchListResponse, PlaybackSessionDto, StatsSettingsResponse } from '@contracts';
import type { FilterMetadata, MenuItem } from '@openng/optimus-ui/api';
import { Button, ButtonDirective, ButtonIcon } from '@openng/optimus-ui/button';
import { Checkbox } from '@openng/optimus-ui/checkbox';
import { IconField } from '@openng/optimus-ui/iconfield';
import { InputIcon } from '@openng/optimus-ui/inputicon';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Menu } from '@openng/optimus-ui/menu';
import { MultiSelect } from '@openng/optimus-ui/multiselect';
import { OverlayBadge } from '@openng/optimus-ui/overlaybadge';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { Select } from '@openng/optimus-ui/select';
import { type ColumnFilter, TableModule } from '@openng/optimus-ui/table';
import { Tag } from '@openng/optimus-ui/tag';
import { ToggleSwitch } from '@openng/optimus-ui/toggleswitch';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import type { TableLazyLoadEvent } from '@openng/optimus-ui/types/table';
import { debounceTime } from 'rxjs';
import { apiUrl } from '../../../core/api/api';
import { itemImageUrl } from '../../../core/api/stats-query';
import { SessionActions, isInProgress, reloadOnSessionChanges } from '../../../core/history/session-actions';
import { stackedLayout } from '../../../core/responsive/media-query';
import type { HistoryFilters } from '../../../interfaces/history-filters';
import type { HistorySort } from '../../../interfaces/history-table-state';
import type { HistoryWatchRow } from '../../../interfaces/history-watch-row';
import type { WatchedShare } from '../../../interfaces/watched-share';
import { MethodTag } from '../../../shared/ui/method-tag/method-tag';
import { countLabel } from '../../../core/i18n/plural';
import { DATE_TIME_FORMAT, formatDuration, playMethodLabel, sessionSubtitle, sessionTitle, sessionWatched } from '../../../shared/pipes/format';
import { DurationPipe, PercentLabelPipe } from '../../../shared/pipes/format.pipes';
import { LibraryPicker } from '../../../shared/ui/library-picker/library-picker';
import { Poster } from '../../../shared/ui/poster/poster';
import { UserAvatar } from '../../../shared/ui/user-avatar/user-avatar';
import { mediaRoute } from '../../../shared/media-route';
import { FilterButtons } from '../../../shared/ui/filter-buttons/filter-buttons';
import { WatchDialog } from '../../../shared/ui/watch-dialog/watch-dialog';
import { HistoryFilterSheet } from '../history-filter-sheet/history-filter-sheet';
import { HistoryList } from '../history-list/history-list';
import { HistoryState, ROWS_PER_PAGE, activeFilterCount, defaultHistoryFilters } from '../history-state';
import { SessionTags } from '../session-tags/session-tags';
import { COMPLETED_BAR, WATCHED_BAR } from '../watched-bar';
import { Card } from '@openng/optimus-ui/card';

const SORTS = new Set<string>(['startedAt', 'playDuration', 'user', 'item'] satisfies HistorySort[]);
/** Délai avant de lancer la recherche pendant la saisie. */
export const SEARCH_DEBOUNCE_MS = 300;

const overlayPt = (label: string) => ({ filterOverlay: { 'aria-label': label }, filterButtonBar: { class: 'hidden' } });
const plays = (count: number) => countLabel(count, { one: $localize`lecture`, other: $localize`lectures` });

/**
 * Prépare l'affichage d'un visionnage : appareil et application communs, étiquettes résumées.
 * Appareil : celui des lectures qui en ont (une lecture rattrapée peut ne pas en avoir) ;
 * « 2 appareils » seulement s'ils diffèrent ; « — » si aucun n'est connu. La méthode de lecture est
 * résumée par `app-method-tag`.
 */
export function watchRow(watch: HistoryWatchDto): HistoryWatchRow {
  const sessions = watch.sessions;
  const first = sessions[0]!;
  const last = sessions[sessions.length - 1]!;
  // Appareils connus seulement : une lecture rattrapée sans appareil ne fait pas « 2 appareils ».
  const withDevice = sessions.filter((session) => !!session.device?.name);
  const devices = [...new Set(withDevice.map((session) => session.device!.name!))];
  const clients = [...new Set(withDevice.map((session) => session.client).filter((client) => client !== null))];
  // Sans visionnage calculé (lecture en cours, masquée…) : la plus forte des lectures.
  const ownShares = sessions.map(sessionWatched).filter((share) => share !== null);
  const ownBest = ownShares.reduce<WatchedShare | null>((best, share) => (best === null || share.percent > best.percent ? share : best), null);
  return {
    key: watch.key,
    watch,
    first,
    tagSource: {
      ...last,
      counted: sessions.some((session) => session.counted === false) ? false : last.counted,
      isEstimated: sessions.some((session) => session.isEstimated),
      hasGap: sessions.some((session) => session.hasGap),
    },
    device: devices.length > 1 ? countLabel(devices.length, { one: $localize`appareil`, other: $localize`appareils` }) : (devices[0] ?? '—'),
    client: devices.length === 1 && clients.length === 1 ? clients[0]! : null,
    watched: watch.completion !== null ? { percent: Math.min(100, Math.round(watch.completion * 100)), estimated: watch.completionEstimated } : ownBest,
    completed: watch.completed === true,
    live: sessions.some(isInProgress),
    mediaRoute: mediaRoute({ id: first.item.id, type: first.item.type, seriesId: first.series?.id ?? null }),
  };
}

type FilterKey = Exclude<keyof HistoryFilters, 'search'>;

/** Filtres réglés dans chaque entonnoir (en-têtes de colonnes, et « État » dans la barre d'outils). */
const FILTER_KEYS = {
  user: ['userIds'],
  media: ['libraryId', 'mediaSearch'],
  device: ['client', 'playMethod'],
  client: ['client'],
  method: ['playMethod'],
  state: ['includeShort', 'includeHidden'],
} as const satisfies Record<string, readonly FilterKey[]>;

/**
 * Paliers du tableau, d'après la largeur de sa carte (en px, mesurée : la barre latérale repliée compte).
 * Dès WIDE_TABLE, les onze colonnes d'origine ; dès ROOMY_TABLE, huit colonnes aux marges d'Optimus ;
 * en dessous, huit colonnes aux cellules resserrées (le tableau défile dans sa carte sous 54rem).
 */
const WIDE_TABLE = 1540;
const ROOMY_TABLE = 1070;

/** Filtre d'une colonne pour p-table : seul l'entonnoir s'en sert (coloré si la valeur n'est pas vide). */
const columnFilter = (value: unknown): FilterMetadata[] => [{ value, matchMode: 'equals', operator: 'and' }];

/**
 * Page « Historique » : toute la base, un visionnage par ligne (p-table en mode lazy : pagination,
 * tri et filtres appliqués par le serveur). Les reprises d'un même visionnage (règle des statistiques)
 * se déplient sous sa ligne. Sur grand écran, onze colonnes ; sinon huit : la part regardée est sous la
 * durée, la méthode sous l'appareil, l'état à côté du titre (paliers : WIDE_TABLE, ROOMY_TABLE). Filtres
 * dans les en-têtes de colonnes (`p-columnFilter` en menu), sauf « État », dans la barre d'outils ; leurs
 * valeurs vivent dans `HistoryState`, p-table ne reçoit que de quoi colorer les entonnoirs. Recherche,
 * nombre de lignes et pagination dans la barre d'outils du tableau. Les lectures courtes, non comptées
 * dans les statistiques, sont masquées par défaut. Filtres, page et tri sont conservés en revenant du
 * détail d'une session. Actions : menu ⋮ d'un visionnage ou d'une lecture, ou cases à cocher et barre
 * d'actions (en lot) : masquer, rendre visible, supprimer définitivement (après confirmation).
 *
 * Sur téléphone et tablette, le tableau laisse la place à une liste par jour (`app-history-list`) : toucher une ligne
 * ouvre le détail du visionnage, « Sélectionner » montre les cases, et un panneau (`app-history-filter-sheet`)
 * réunit les filtres et le tri.
 */
@Component({
  selector: 'app-history-page',
  imports: [PercentLabelPipe, 
    DatePipe, NgTemplateOutlet, DurationPipe, FormsModule, RouterLink, Button, ButtonDirective, ButtonIcon, Checkbox, IconField, InputIcon, InputText, Menu, MultiSelect, OverlayBadge, ProgressBar, Select, TableModule, Tag,
    ToggleSwitch, Tooltip, FilterButtons, HistoryFilterSheet, HistoryList, LibraryPicker, MethodTag, Poster, SessionTags, UserAvatar, WatchDialog,
    Card
],
  templateUrl: './history-page.html',
  styleUrl: './history-page.css',
})
export class HistoryPage {
  protected readonly state = inject(HistoryState);
  private readonly actions = inject(SessionActions);
  private readonly locale = inject(LOCALE_ID);
  private readonly scroller = inject(ViewportScroller);
  /** Téléphone et tablette : liste par jour au lieu du tableau. */
  protected readonly stacked = stackedLayout();
  protected readonly filters = this.state.filters;
  /** Recherche générale saisie ; appliquée aux filtres après une courte pause. */
  protected readonly search = signal(this.filters().search);
  /**
   * Choix en cours dans l'entonnoir ouvert : repris des filtres à l'ouverture, appliqués seulement
   * par « Appliquer » (ou Entrée dans le nom du média) ; abandonnés si l'entonnoir se ferme autrement.
   */
  protected readonly draft = signal<HistoryFilters>(this.filters());
  protected readonly filterKeys = FILTER_KEYS;

  protected readonly history = httpResource<HistoryWatchListResponse>(() => {
    const filters = this.filters();
    const table = this.state.table();
    const params = {
      limit: table.rows,
      offset: table.first,
      sort: table.sortField,
      order: table.sortOrder === 1 ? 'asc' : 'desc',
      includeShort: filters.includeShort,
      hidden: filters.includeHidden ? 'include' : null,
      q: filters.search,
      // Plusieurs utilisateurs : `userId` répété dans l'adresse.
      userId: filters.userIds.length > 0 ? filters.userIds : null,
      libraryId: filters.libraryId,
      media: filters.mediaSearch,
      client: filters.client,
      playMethod: filters.playMethod,
    };
    return {
      url: apiUrl('history/watches'),
      params: Object.fromEntries(Object.entries(params).filter(([, value]) => value !== null && value !== '')) as Record<string, string | number | boolean | string[]>,
    };
  });
  protected readonly filterValues = httpResource<HistoryFiltersResponse>(() => apiUrl('history/filters'));
  private readonly statsSettings = httpResource<StatsSettingsResponse>(() => apiUrl('settings/stats'));

  protected readonly rows = computed(() => (this.history.hasValue() ? this.history.value().items.map(watchRow) : []));
  protected readonly total = computed(() => (this.history.hasValue() ? this.history.value().total : 0));
  protected readonly summary = computed(() => {
    if (!this.history.hasValue()) return $localize`Chargement de l’historique…`;
    return this.total() === 0 ? $localize`Aucun visionnage` : countLabel(this.total(), { one: $localize`visionnage`, other: $localize`visionnages` });
  });

  protected readonly rowsPerPage = ROWS_PER_PAGE.map((value) => ({ label: String(value), value }));
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.total() / this.state.table().rows)));
  protected readonly page = computed(() => Math.min(this.pageCount(), Math.floor(this.state.table().first / this.state.table().rows) + 1));

  protected readonly users = computed(() => this.filterValues.value()?.users ?? []);
  protected readonly clients = computed(() => (this.filterValues.value()?.clients ?? []).map((client) => ({ label: client, value: client })));
  protected readonly methods = computed(() => (this.filterValues.value()?.playMethods ?? []).map((method) => ({ label: playMethodLabel(method), value: method })));
  protected readonly shortHint = computed(() => {
    const seconds = this.statsSettings.value()?.settings.minPlaySeconds;
    return seconds === undefined ? $localize`Non comptées dans les statistiques` : $localize`Moins de ${formatDuration(seconds * 1000)}:duration:, non comptées dans les statistiques`;
  });

  /** Au moins un filtre ou une recherche (saisie comprise) : « Réinitialiser les filtres » est utile. */
  protected readonly hasFilters = computed(() => {
    const defaults = defaultHistoryFilters();
    const filters = this.filters();
    return this.search().trim() !== '' || (Object.keys(defaults) as (keyof HistoryFilters)[]).some((key) => JSON.stringify(filters[key]) !== JSON.stringify(defaults[key]));
  });

  /** Filtres actifs par colonne, pour que p-table colore les entonnoirs. */
  protected readonly columnFilters = computed(() => {
    const filters = this.filters();
    return {
      media: columnFilter(filters.libraryId !== null || filters.mediaSearch !== '' ? true : null),
      user: columnFilter(filters.userIds),
      device: this.wideTable()
        ? columnFilter(filters.client)
        : columnFilter(filters.client !== null || filters.playMethod !== null ? true : null),
      method: columnFilter(filters.playMethod),
      state: columnFilter(filters.includeShort || filters.includeHidden ? true : null),
    };
  });

  /** Téléphone et tablette : panneau des filtres ouvert, visionnage affiché dans la boîte de détail, sélection en cours. */
  protected readonly filtersOpen = signal(false);
  protected readonly opened = signal<HistoryWatchDto | null>(null);
  protected readonly selecting = signal(false);
  protected readonly filterCount = computed(() => activeFilterCount(this.filters()));
  protected readonly filterLabel = computed(() => {
    if (this.filterCount() === 0) return $localize`Filtres et tri`;
    return $localize`Filtres et tri (${countLabel(this.filterCount(), { one: $localize`filtre actif`, other: $localize`filtres actifs` })}:filters:)`;
  });
  protected readonly byDate = computed(() => this.state.table().sortField === 'startedAt');
  /** Tous les visionnages de la page sont cochés. */
  protected readonly pageSelected = computed(() => {
    const keys = new Set(this.selection().map((row) => row.key));
    return this.rows().length > 0 && this.rows().every((row) => keys.has(row.key));
  });

  /** Visionnages cochés (toutes pages confondues, tant que les filtres ne changent pas). */
  protected readonly selection = signal<HistoryWatchRow[]>([]);
  /** Lectures cochées une à une dans un visionnage déplié (sans que tout le visionnage le soit). */
  protected readonly checkedSessions = signal<PlaybackSessionDto[]>([]);
  protected readonly selectedSessions = computed(() => [...this.selection().flatMap((row) => row.watch.sessions), ...this.checkedSessions()]);
  protected readonly hasSelection = computed(() => this.selection().length > 0 || this.checkedSessions().length > 0);
  protected readonly selectionSummary = computed(() => {
    const watches = this.selection().length;
    const single = this.checkedSessions().length;
    const inWatches = this.selectedSessions().length - single;
    if (watches === 0 && single === 0) return '';
    if (watches === 0) return countLabel(single, { one: $localize`lecture sélectionnée`, other: $localize`lectures sélectionnées` });
    const selectedWatches = countLabel(watches, { one: $localize`visionnage sélectionné`, other: $localize`visionnages sélectionnés` });
    const watchCount = countLabel(watches, { one: $localize`visionnage`, other: $localize`visionnages` });
    if (single === 0) return inWatches > watches ? $localize`${selectedWatches}:watches: (${plays(inWatches)}:plays:)` : selectedWatches;
    if (inWatches > watches) return $localize`${watchCount}:watches: (${plays(inWatches)}:plays:) et ${plays(single)}:single: sélectionnés`;
    return $localize`${watchCount}:watches: et ${plays(single)}:single: sélectionnés`;
  });
  protected readonly selectionHasHidden = computed(() => this.selectedSessions().some((session) => session.hiddenAt !== null));
  protected readonly selectionHasVisible = computed(() => this.selectedSessions().some((session) => session.hiddenAt === null));
  protected readonly selectionDeletable = computed(() => this.selectedSessions().some((session) => !isInProgress(session)));
  protected readonly working = signal(false);

  /** Actions de la ligne dont le menu est ouvert. */
  protected readonly menuItems = signal<MenuItem[]>([]);
  /** Ligne dont le menu est ouvert (`aria-expanded` de son bouton). */
  protected readonly openKey = signal<string | null>(null);
  private pendingKey: string | null = null;

  constructor() {
    const view = inject(DOCUMENT).defaultView;
    effect((onCleanup) => {
      const card: HTMLElement | undefined = this.tableCard()?.nativeElement;
      if (!card || typeof view?.ResizeObserver !== 'function') return;
      const observer = new view.ResizeObserver(([entry]) => this.cardWidth.set(entry?.contentRect.width ?? 0));
      observer.observe(card);
      onCleanup(() => observer.disconnect());
    });
    reloadOnSessionChanges(() => [this.history, this.filterValues]);
    // Autres filtres : la sélection ne correspond plus à ce qui est affiché.
    effect(() => {
      this.filters();
      this.clearSelection();
    });
    toObservable(this.search)
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), takeUntilDestroyed())
      .subscribe((text) => {
        if (text.trim() !== this.filters().search) this.state.setFilter('search', text.trim());
      });
  }

  /** « Réinitialiser les filtres » : tous les filtres et la recherche à zéro (tri et nombre de lignes gardés). */
  protected resetFilters(): void {
    this.search.set('');
    this.state.setFilters(defaultHistoryFilters());
  }

  /** Entonnoir ouvert : le brouillon repart des filtres appliqués. */
  protected openDraft(): void {
    this.draft.set(this.filters());
  }

  protected setDraft<K extends keyof HistoryFilters>(key: K, value: HistoryFilters[K]): void {
    this.draft.update((draft) => ({ ...draft, [key]: value }));
  }

  /** « Appliquer » : les choix de la colonne passent dans les filtres, puis l'entonnoir se ferme. */
  protected applyFilter(keys: readonly FilterKey[], filter: ColumnFilter): void {
    const draft = { ...this.draft(), mediaSearch: this.draft().mediaSearch.trim() };
    this.state.setFilters(Object.fromEntries(keys.map((key) => [key, draft[key]])));
    filter.hide();
  }

  /** « Effacer » : la colonne revient à ses valeurs par défaut, puis l'entonnoir se ferme. */
  protected clearFilter(keys: readonly FilterKey[], filter: ColumnFilter): void {
    const defaults = defaultHistoryFilters();
    this.state.setFilters(Object.fromEntries(keys.map((key) => [key, defaults[key]])));
    filter.hide();
  }

  /** Tri changé dans le tableau (la page et le nombre de lignes se règlent dans la barre d'outils). */
  protected load(event: TableLazyLoadEvent): void {
    this.state.table.update((table) => ({
      ...table,
      first: event.first ?? table.first,
      sortField: typeof event.sortField === 'string' && SORTS.has(event.sortField) ? (event.sortField as HistorySort) : 'startedAt',
      sortOrder: event.sortOrder === 1 ? 1 : -1,
    }));
  }

  /** Va à une page (1 à `pageCount`). */
  protected goToPage(page: number): void {
    const target = Math.min(Math.max(page, 1), this.pageCount());
    this.state.table.update((table) => ({ ...table, first: (target - 1) * table.rows }));
  }

  /** Pagination du bas de la liste (téléphone et tablette) : la page suivante se lit depuis son début. */
  protected goToPageFromBottom(page: number): void {
    this.goToPage(page);
    this.scroller.scrollToPosition([0, 0]);
  }

  /** Nombre de lignes par page ; retour à la première page. */
  protected setRows(rows: number): void {
    this.state.table.update((table) => ({ ...table, rows, first: 0 }));
  }

  /** Menu ⋮ d'un visionnage (toutes ses lectures) ou d'une seule lecture. */
  protected openMenu(event: Event, key: string, sessions: PlaybackSessionDto[], menu: Menu): void {
    const first = sessions[0]!;
    this.menuItems.set(this.actions.menuItems(sessions, $localize`de « ${this.title(first)}:title: » (${first.user.name}:user:)`));
    this.pendingKey = key;
    menu.toggle(event);
  }

  protected menuShown(): void {
    this.openKey.set(this.pendingKey);
  }

  protected menuHidden(): void {
    this.openKey.set(null);
  }

  protected rowMenuLabel(row: HistoryWatchRow): string {
    const count = row.watch.sessions.length;
    const title = this.title(row.first);
    const user = row.first.user.name;
    return count > 1
      ? $localize`Actions sur les ${count}:count: lectures de ${title}:title: par ${user}:user:`
      : $localize`Actions sur la lecture de ${title}:title: par ${user}:user:`;
  }

  protected sessionMenuLabel(session: PlaybackSessionDto): string {
    return $localize`Actions sur la lecture du ${formatDate(session.startedAt, DATE_TIME_FORMAT, this.locale)}:date:`;
  }

  protected selectLabel(row: HistoryWatchRow): string {
    return $localize`Sélectionner ${this.title(row.first)}:title:, ${row.first.user.name}:user:, ${formatDate(row.watch.watchedAt, DATE_TIME_FORMAT, this.locale)}:date:`;
  }

  protected clearSelection(): void {
    this.selection.set([]);
    this.checkedSessions.set([]);
  }

  /** Téléphone et tablette : « Sélectionner » montre les cases, « Terminer » les retire et oublie la sélection. */
  protected toggleSelecting(): void {
    this.selecting.update((selecting) => !selecting);
    this.clearSelection();
  }

  /** Téléphone et tablette : coche ou décoche un visionnage (toutes ses lectures). */
  protected toggleRow(row: HistoryWatchRow): void {
    const others = this.selection().filter((selected) => selected.key !== row.key);
    this.selectionChanged(others.length === this.selection().length ? [...others, row] : others);
  }

  /** Téléphone et tablette : « Tout cocher » ou « Tout décocher », pour la page affichée. */
  protected togglePage(): void {
    const keys = new Set(this.rows().map((row) => row.key));
    const others = this.selection().filter((row) => !keys.has(row.key));
    this.selectionChanged(this.pageSelected() ? others : [...others, ...this.rows()]);
  }

  /**
   * Visionnages cochés ou décochés (case de la ligne ou de l'en-tête) : leurs lectures cochées une à une
   * sont oubliées, la case du visionnage décide pour toutes.
   */
  protected selectionChanged(rows: HistoryWatchRow[]): void {
    const before = new Set(this.selection().map((row) => row.key));
    const after = new Set(rows.map((row) => row.key));
    const changed = [...this.selection(), ...rows].filter((row) => before.has(row.key) !== after.has(row.key));
    const ids = new Set(changed.flatMap((row) => row.watch.sessions.map((session) => session.id)));
    this.selection.set(rows);
    if (ids.size > 0) this.checkedSessions.update((sessions) => sessions.filter((session) => !ids.has(session.id)));
  }

  /** Case d'une lecture dépliée : cochée seule, ou avec tout son visionnage. */
  protected isSessionChecked(row: HistoryWatchRow, session: PlaybackSessionDto): boolean {
    return this.selection().some((selected) => selected.key === row.key) || this.checkedSessions().some((checked) => checked.id === session.id);
  }

  /**
   * Coche ou décoche une lecture dépliée. Décocher une lecture d'un visionnage coché garde ses autres
   * lectures ; cocher la dernière lecture qui manquait coche le visionnage entier.
   */
  protected toggleSession(row: HistoryWatchRow, session: PlaybackSessionDto, checked: boolean): void {
    const sessions = row.watch.sessions;
    const ids = new Set(sessions.map((entry) => entry.id));
    const others = this.checkedSessions().filter((entry) => !ids.has(entry.id));
    const wholeWatch = this.selection().some((selected) => selected.key === row.key);
    let inWatch = wholeWatch ? sessions : this.checkedSessions().filter((entry) => ids.has(entry.id));
    inWatch = checked ? [...inWatch.filter((entry) => entry.id !== session.id), session] : inWatch.filter((entry) => entry.id !== session.id);
    const rowsWithout = this.selection().filter((selected) => selected.key !== row.key);
    if (inWatch.length === sessions.length) {
      this.selection.set([...rowsWithout, row]);
      this.checkedSessions.set(others);
    } else {
      this.selection.set(rowsWithout);
      this.checkedSessions.set([...others, ...inWatch]);
    }
  }

  protected sessionSelectLabel(session: PlaybackSessionDto): string {
    return $localize`Sélectionner la lecture du ${formatDate(session.startedAt, DATE_TIME_FORMAT, this.locale)}:date:`;
  }

  /** Masque ou rend visibles les lectures cochées. */
  protected async hideSelection(hidden: boolean): Promise<void> {
    const ids = this.selectedSessions()
      .filter((session) => (session.hiddenAt !== null) !== hidden)
      .map((session) => session.id);
    await this.run(() => this.actions.setHidden(ids, hidden));
  }

  /** Supprime définitivement les lectures cochées (après confirmation). */
  protected async deleteSelection(): Promise<void> {
    await this.run(() => this.actions.remove(this.selectedSessions()));
  }

  private async run(action: () => Promise<boolean>): Promise<void> {
    this.working.set(true);
    try {
      if (await action()) {
        this.clearSelection();
        this.selecting.set(false);
      }
    } finally {
      this.working.set(false);
    }
  }

  /** Visionnages datés à leur fin (réglage « Date d'un visionnage ») : lectures dépliées de la plus récente à la plus ancienne. */
  protected readonly newestFirst = computed(() => this.statsSettings.value()?.settings.watchDate !== 'start');

  /** Lectures dépliées d'un visionnage : « Lecture » pour la première, « Reprise » ensuite ; ordre selon le réglage. */
  protected expandedSessions(row: HistoryWatchRow): { session: PlaybackSessionDto; label: string }[] {
    const entries = row.watch.sessions.map((session, index) => ({ session, label: index === 0 ? $localize`Lecture` : $localize`Reprise` }));
    return this.newestFirst() ? entries.reverse() : entries;
  }

  protected title(session: PlaybackSessionDto): string {
    return sessionTitle(session);
  }

  protected subtitle(session: PlaybackSessionDto): string {
    return sessionSubtitle(session);
  }

  protected imageUrl(session: PlaybackSessionDto): string {
    return itemImageUrl(session.series?.id ?? session.item.id, null, 80);
  }

  /** Largeur de la carte du tableau, suivie par un ResizeObserver ; 0 tant qu'elle n'est pas mesurée. */
  private readonly tableCard = viewChild('tableCard', { read: ElementRef });
  private readonly cardWidth = signal(0);
  /** Grand écran : colonnes Regardé, Méthode et État à part, filtre de la méthode dans sa colonne. */
  protected readonly wideTable = computed(() => this.cardWidth() >= WIDE_TABLE);
  /** Écran étroit (vers 1 280 px) : cellules resserrées. */
  protected readonly compactTable = computed(() => this.cardWidth() < ROOMY_TABLE);
  /** Entonnoir « Appareil » : l'application seule sur grand écran, l'application et la méthode sinon. */
  protected readonly deviceKeys = computed(() => (this.wideTable() ? FILTER_KEYS.client : FILTER_KEYS.device));

  /** Cellules resserrées (palier étroit) : le tableau tient sans défiler dès 1 280 px de large. */
  protected readonly tableTokens = { headerCell: { padding: '0.625rem 0.5rem' }, bodyCell: { padding: '0.625rem 0.5rem' } };
  /** Filtre « État » dans la barre d'outils : bouton avec son nom, comme ses voisins. */
  protected readonly stateButtonProps = { filter: { label: $localize`État`, severity: 'secondary' as const, outlined: true }, inline: undefined, popover: undefined };

  /** Part regardée, sous la durée : barre fine, verte pour un visionnage terminé. */
  protected readonly barTokens = WATCHED_BAR;
  protected readonly text = {
    done: $localize`Terminer`,
    select: $localize`Sélectionner`,
    noneChecked: $localize`Aucun visionnage coché`,
    uncheckAll: $localize`Tout décocher`,
    checkAll: $localize`Tout cocher`,
  };
  /** Noms des entonnoirs et de leurs fenêtres (sans barre de boutons : les filtres s'appliquent par « Appliquer »). */
  protected readonly filterPt = {
    state: { pcColumnFilterButton: { root: { 'aria-label': $localize`État : filtrer` } }, filterOverlay: { 'aria-label': $localize`Filtrer : État` }, filterButtonBar: { class: 'hidden' } },
    user: overlayPt($localize`Filtrer : Utilisateur`),
    media: overlayPt($localize`Filtrer : Média`),
    device: overlayPt($localize`Filtrer : Appareil`),
    deviceAndMethod: overlayPt($localize`Filtrer : Appareil et méthode`),
    method: overlayPt($localize`Filtrer : Méthode`),
  };
  protected readonly completedBarTokens = COMPLETED_BAR;

  protected watched(session: PlaybackSessionDto): WatchedShare | null {
    return sessionWatched(session);
  }

  protected detailLabel(session: PlaybackSessionDto): string {
    return $localize`Détail de la lecture du ${formatDate(session.startedAt, DATE_TIME_FORMAT, this.locale)}:date:`;
  }

  protected toggleLabel(row: HistoryWatchRow, expanded: boolean): string {
    return sessionsToggleLabel(expanded, row.watch.sessions.length, this.title(row.first));
  }
}

/** Nom du bouton qui déplie les lectures d'un visionnage. */
export function sessionsToggleLabel(expanded: boolean, count: number, title: string): string {
  return expanded
    ? $localize`Masquer les ${count}:count: lectures de ${title}:title:`
    : $localize`Afficher les ${count}:count: lectures de ${title}:title:`;
}
