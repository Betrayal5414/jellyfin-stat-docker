import { httpResource } from '@angular/common/http';
import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import type { CatalogEntryDto, CatalogResponse, CatalogSort, TopMediaResponse } from '@contracts';
import { Card } from '@openng/optimus-ui/card';
import { Carousel } from '@openng/optimus-ui/carousel';
import { IconField } from '@openng/optimus-ui/iconfield';
import { InputIcon } from '@openng/optimus-ui/inputicon';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Paginator } from '@openng/optimus-ui/paginator';
import { Select } from '@openng/optimus-ui/select';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { ToggleSwitch } from '@openng/optimus-ui/toggleswitch';
import type { ButtonProps } from '@openng/optimus-ui/types/button';
import type { PaginatorState } from '@openng/optimus-ui/types/paginator';
import { debounceTime } from 'rxjs';
import { apiUrl } from '../../../core/api/api';
import { periodParams } from '../../../core/api/stats-query';
import type { NavItem } from '../../../interfaces/nav-item';
import type { PeriodRange } from '../../../interfaces/period-range';
import { formatDuration } from '../../../shared/pipes/format';
import { LibraryPicker, readStoredLibrary } from '../../../shared/ui/library-picker/library-picker';
import { MediaCard } from '../../../shared/ui/media-card/media-card';
import { PeriodPicker, initialPeriod } from '../../../shared/ui/period-picker/period-picker';
import { countLabel } from '../../../core/i18n/plural';

/** Vignettes visées par page du catalogue ; la page compte toujours des rangées pleines. */
export const CATALOG_PAGE_SIZE = 24;
/** Plafond de l'API (`limit` de `GET /items`). */
export const CATALOG_MAX_PAGE_SIZE = 100;
/** Largeur minimale d'une colonne et espace entre colonnes (rem), comme la grille du CSS. */
export const CATALOG_MIN_COLUMN_REM = 8.5;
export const CATALOG_COLUMN_GAP_REM = 1;

/** Nombre de colonnes que la largeur permet (0 : largeur inconnue). */
export function catalogColumns(widthPx: number, remPx: number): number {
  if (!(widthPx > 0) || !(remPx > 0)) return 0;
  const column = CATALOG_MIN_COLUMN_REM * remPx;
  const gap = CATALOG_COLUMN_GAP_REM * remPx;
  return Math.max(1, Math.floor((widthPx + gap) / (column + gap)));
}

/**
 * Vignettes par page : un multiple du nombre de colonnes, pour que la dernière rangée soit pleine,
 * proche de `CATALOG_PAGE_SIZE`, sur deux rangées au moins et sous le plafond de l'API.
 */
export function catalogPageSize(columns: number): number {
  if (columns <= 0) return CATALOG_PAGE_SIZE;
  const rows = Math.max(2, Math.ceil(CATALOG_PAGE_SIZE / columns));
  return Math.max(1, Math.min(rows, Math.floor(CATALOG_MAX_PAGE_SIZE / columns))) * columns;
}
/** Les plus regardés : nombre chargé (trois pages de six affiches sur un grand écran). */
export const TOP_LIMIT = 18;
/** Largeur minimale d'une affiche du carrousel, marges comprises, et place des deux flèches (rem). */
export const TOP_SLIDE_MIN_REM = 9.25;
export const TOP_ARROWS_REM = 5;

/**
 * Affiches visibles à la fois dans le carrousel des plus regardés, d'après la largeur de la zone :
 * deux au moins (téléphone), six par défaut tant que la largeur est inconnue.
 */
export function topVisible(widthPx: number, remPx: number): number {
  if (!(widthPx > 0) || !(remPx > 0)) return 6;
  return Math.max(2, Math.floor((widthPx - TOP_ARROWS_REM * remPx) / (TOP_SLIDE_MIN_REM * remPx)));
}

/** Délai avant de lancer la recherche pendant la saisie. */
export const CATALOG_SEARCH_DEBOUNCE_MS = 300;

const plural = (count: number, one: string, many: string) => countLabel(count, { one, other: many });

/** Chiffres d'une vignette : « 3 visionnages · 2 h 05 » ou « Aucun visionnage ». */
export function catalogMeta(entry: Pick<CatalogEntryDto, 'watchCount' | 'totalPlayMs'>, unit: 'visionnage' | 'épisode vu'): string {
  if (entry.watchCount === 0) return $localize`Aucun visionnage`;
  const count = unit === 'visionnage' ? plural(entry.watchCount, $localize`visionnage`, $localize`visionnages`) : plural(entry.watchCount, $localize`épisode vu`, $localize`épisodes vus`);
  return `${count} · ${formatDuration(entry.totalPlayMs)}`;
}

/**
 * Pages « Films » et « Séries » (le type vient de l'entrée du menu) : les plus regardés sur la
 * période dans un carrousel (autant d'affiches que la largeur en permet), puis tout le catalogue en grille d'affiches (pagination, recherche, tri, bibliothèque,
 * médias supprimés sur demande), servi page par page par l'API. La grille mesure sa largeur : le
 * nombre de colonnes en découle, et chaque page en est un multiple (rangées toujours pleines, sauf
 * la toute dernière page du catalogue).
 */
@Component({
  selector: 'app-catalog-page',
  imports: [FormsModule, Card, Carousel, IconField, InputIcon, InputText, Paginator, Select, Skeleton, ToggleSwitch, LibraryPicker, MediaCard, PeriodPicker],
  templateUrl: './catalog-page.html',
  styleUrl: './catalog-page.css',
})
export class CatalogPage {
  /** Entrée du menu (donnée de la route) : `films` ou `series`. */
  readonly navItem = input.required<NavItem>();

  protected readonly isSeries = computed(() => this.navItem().path === 'series');
  protected readonly type = computed(() => (this.isSeries() ? 'Series' : 'Movie'));
  protected readonly periodKey = computed(() => `jfs-${this.navItem().path}-period`);
  protected readonly libraryKey = computed(() => `jfs-${this.navItem().path}-library`);
  protected readonly period = linkedSignal<PeriodRange>(() => initialPeriod(this.periodKey()));
  protected readonly library = linkedSignal<string | null>(() => readStoredLibrary(this.libraryKey()));

  /** Texte saisi ; appliqué à la recherche après une courte pause. */
  protected readonly searchText = signal('');
  protected readonly search = signal('');
  /** Tri par défaut : les ajouts les plus récents (dernier épisode ajouté pour une série). */
  protected readonly sort = signal<CatalogSort>('added');
  protected readonly includeDeleted = signal(false);
  /** Zone de la grille, mesurée pour connaître la largeur disponible. */
  private readonly area = viewChild<ElementRef<HTMLElement>>('area');
  private readonly areaWidth = signal(0);
  /** Largeur connue (ou impossible à mesurer) : le catalogue n'est demandé qu'ensuite, une seule fois. */
  private readonly measured = signal(false);
  private readonly remPx = signal(16);
  /** Colonnes de la grille (0 tant que la largeur n'est pas mesurée : la grille du CSS s'applique). */
  protected readonly columns = computed(() => catalogColumns(this.areaWidth(), this.remPx()));
  protected readonly pageSize = computed(() => catalogPageSize(this.columns()));
  protected readonly gridColumns = computed(() => (this.columns() > 0 ? `repeat(${this.columns()}, minmax(0, 1fr))` : null));
  protected readonly skeletons = computed(() => Array.from({ length: this.pageSize() }, (_, index) => index));

  /** Premier élément de la page : revient à 0 dès qu'un filtre change ; reste aligné sur les pages quand leur taille change. */
  protected readonly first = linkedSignal<{ filters: unknown[]; size: number }, number>({
    source: () => ({ filters: [this.search(), this.sort(), this.includeDeleted(), this.period(), this.library(), this.type()], size: this.pageSize() }),
    computation: (source, previous) => {
      if (!previous || source.filters.some((value, index) => value !== previous.source.filters[index])) return 0;
      return Math.floor(previous.value / source.size) * source.size;
    },
  });

  protected readonly sortOptions: { label: string; value: CatalogSort }[] = [
    { label: $localize`Ajoutés récemment`, value: 'added' },
    { label: $localize`Les plus regardés`, value: 'plays' },
    { label: $localize`Le plus de temps`, value: 'duration' },
    { label: $localize`Titre`, value: 'title' },
    { label: $localize`Année de sortie`, value: 'year' },
    { label: $localize`Vus récemment`, value: 'lastWatched' },
  ];

  private readonly libraryParam = computed((): Record<string, string> => {
    const id = this.library();
    return id === null ? {} : { libraryId: id };
  });

  protected readonly top = httpResource<TopMediaResponse>(() => ({
    url: apiUrl('stats/top-media'),
    params: { ...periodParams(this.period()), ...this.libraryParam(), type: this.type(), limit: TOP_LIMIT },
  }));

  protected readonly catalog = httpResource<CatalogResponse>(() => {
    if (!this.measured()) return undefined;
    const params: Record<string, string | number | boolean> = {
      ...periodParams(this.period()),
      ...this.libraryParam(),
      type: this.type(),
      sort: this.sort(),
      limit: this.pageSize(),
      offset: this.first(),
      includeDeleted: this.includeDeleted(),
    };
    if (this.search()) params['q'] = this.search();
    return { url: apiUrl('items'), params };
  });

  protected readonly heading = computed(() => (this.isSeries() ? $localize`Séries` : $localize`Films`));
  protected readonly text = { searchShow: $localize`Rechercher une série`, searchFilm: $localize`Rechercher un film` };
  protected readonly unit = computed(() => (this.isSeries() ? 'épisode vu' : 'visionnage'));
  /** Les plus regardés, avec leur rang (lu par les lecteurs d'écran avant chaque affiche). */
  protected readonly topItems = computed(() => (this.top.hasValue() ? this.top.value().items.map((entry, index) => ({ ...entry, rank: index + 1 })) : []));
  /** Affiches visibles à la fois, d'après la largeur mesurée (comme les colonnes du catalogue). */
  protected readonly topPerPage = computed(() => topVisible(this.areaWidth(), this.remPx()));
  /** Points sous le carrousel : seulement s'il y a plusieurs pages, et pas trop (téléphone : flèches seules). */
  protected readonly topIndicators = computed(() => {
    const pages = Math.ceil(this.topItems().length / this.topPerPage());
    return pages > 1 && pages <= 6;
  });
  /** Squelettes au chargement : autant que d'affiches visibles. */
  protected readonly topSkeletons = computed(() => Array.from({ length: this.topPerPage() }, (_, index) => index));
  /**
   * Flèches : p-carousel pose leur nom sur l'enveloppe `p-button`, pas sur le bouton lui-même ;
   * `ariaLabel` dans les options du bouton le pose sur le vrai bouton.
   */
  protected readonly prevButtonProps: ButtonProps = { severity: 'secondary', text: true, rounded: true, ariaLabel: $localize`Affiches précédentes` };
  protected readonly nextButtonProps: ButtonProps = { severity: 'secondary', text: true, rounded: true, ariaLabel: $localize`Affiches suivantes` };
  protected readonly items = computed(() => (this.catalog.hasValue() ? this.catalog.value().items : []));
  protected readonly total = computed(() => (this.catalog.hasValue() ? this.catalog.value().total : 0));
  protected readonly summary = computed(() => {
    if (!this.catalog.hasValue()) return $localize`Chargement du catalogue…`;
    const total = this.total();
    if (total === 0) return this.search() ? $localize`Aucun résultat` : $localize`Catalogue vide`;
    return this.isSeries() ? plural(total, $localize`série`, $localize`séries`) : plural(total, $localize`film`, $localize`films`);
  });

  constructor() {
    const document = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const element = this.area()?.nativeElement;
      const view = document.defaultView;
      if (element && view) {
        // Mesure immédiate : le catalogue ne dépend jamais d'un rappel de l'observateur pour être demandé.
        this.remPx.set(Number.parseFloat(view.getComputedStyle(document.documentElement).fontSize) || 16);
        this.areaWidth.set(element.getBoundingClientRect().width);
      }
      this.measured.set(true);
      if (!element || !view || typeof view.ResizeObserver !== 'function') return;
      // Ensuite, seuls les redimensionnements changent la largeur (et donc les colonnes et la taille des pages).
      const observer = new view.ResizeObserver(([entry]) => this.areaWidth.set(entry?.contentRect.width ?? 0));
      observer.observe(element);
      destroyRef.onDestroy(() => observer.disconnect());
    });
    toObservable(this.searchText)
      .pipe(debounceTime(CATALOG_SEARCH_DEBOUNCE_MS), takeUntilDestroyed())
      .subscribe((text) => this.search.set(text.trim()));
  }

  protected meta(entry: Pick<CatalogEntryDto, 'watchCount' | 'totalPlayMs'>): string {
    return catalogMeta(entry, this.unit() as 'visionnage' | 'épisode vu');
  }

  protected changePage(event: PaginatorState): void {
    this.first.set(event.first ?? 0);
  }
}
