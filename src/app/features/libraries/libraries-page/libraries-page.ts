import { httpResource } from '@angular/common/http';
import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { LibraryDto, LibraryListResponse } from '@contracts';
import { Card } from '@openng/optimus-ui/card';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { apiUrl } from '../../../core/api/api';
import { itemImageUrl, periodParams } from '../../../core/api/stats-query';
import type { PeriodRange } from '../../../interfaces/period-range';
import { formatBytes, formatDuration, formatRelativeTime } from '../../../shared/pipes/format';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';
import { Poster } from '../../../shared/ui/poster/poster';
import { PeriodPicker, initialPeriod } from '../../../shared/ui/period-picker/period-picker';
import { displayedLibraries, libraryContent, libraryType } from '../library-format';
import { countLabel } from '../../../core/i18n/plural';

/** Période choisie sur la page des bibliothèques et sur leurs fiches. */
export const LIBRARIES_PERIOD_KEY = 'jfs-libraries-period';

const plural = (count: number, one: string, many: string) => countLabel(count, { one, other: many });

/** Largeur demandée pour l'image d'une bibliothèque (environ 230 px à l'écran, écrans denses). */
const IMAGE_WIDTH = 480;

/**
 * Page « Bibliothèques » : une ligne par bibliothèque (maquette L2). À gauche l'image Jellyfin de la
 * bibliothèque, puis son nom et son contenu ; au centre le temps regardé sur la période, sa part dans
 * le total avec une barre, et des pastilles (visionnages, utilisateurs, durée du contenu, taille) ; à
 * droite la dernière lecture. Non suivies, supprimées de Jellyfin et non prises en charge écartées.
 */
@Component({
  selector: 'app-libraries-page',
  imports: [RouterLink, Card, ProgressBar, Skeleton, EmptyState, PeriodPicker, Poster],
  templateUrl: './libraries-page.html',
  styleUrl: './libraries-page.css',
})
export class LibrariesPage {
  protected readonly periodKey = LIBRARIES_PERIOD_KEY;
  protected readonly period = signal<PeriodRange>(initialPeriod(LIBRARIES_PERIOD_KEY));

  /** Carte : corps resserré, titre plus petit. */
  protected readonly cardTokens = { body: { padding: '1rem', gap: '0.25rem' }, title: { fontSize: '1.05rem', fontWeight: '600' } };
  /**
   * Le corps de la carte est une grille. Sur grand écran (dès 768 px), quatre colonnes : image, nom
   * et contenu, chiffres, dernière lecture. Sur téléphone, une seule : image, nom, contenu, chiffres,
   * dernière lecture. Le contenu de la carte est transparent (`contents`) : ses blocs sont placés
   * dans cette grille (classes `library__*` du composant).
   */
  protected readonly cardPt = {
    body: { class: 'grid grid-cols-1 gap-y-1 md:grid-cols-[13rem_11rem_minmax(0,1fr)_20rem] md:items-center md:gap-x-6' },
    title: { role: 'heading', 'aria-level': 2, class: 'md:col-start-2 md:row-start-1 md:self-end' },
    subtitle: { class: 'text-sm md:col-start-2 md:row-start-2 md:self-start' },
    content: { class: 'contents' },
  };
  /** Barre fine de la part du temps regardé (couleur d'accent par défaut). */
  protected readonly barTokens = { root: { height: '0.375rem' } };

  protected readonly libraries = httpResource<LibraryListResponse>(() => ({ url: apiUrl('libraries'), params: periodParams(this.period()) }));

  protected readonly cards = computed(() => {
    const shown = displayedLibraries(this.libraries.hasValue() ? this.libraries.value().items : []);
    // Part du temps : rapportée au temps regardé de toutes les bibliothèques affichées sur la période.
    const totalPlayMs = shown.reduce((sum, library) => sum + library.totalPlayMs, 0);
    return shown.map((library: LibraryDto) => ({
      id: library.id,
      name: library.name,
      type: libraryType(library.collectionType),
      image: library.primaryImageTag ? itemImageUrl(library.id, library.primaryImageTag, IMAGE_WIDTH) : null,
      content: libraryContent(library.itemCounts),
      time: formatDuration(library.totalPlayMs),
      share: totalPlayMs > 0 ? Math.round((library.totalPlayMs / totalPlayMs) * 100) : 0,
      facts: [
        { label: $localize`Visionnages`, value: plural(library.watchCount, $localize`visionnage`, $localize`visionnages`) },
        { label: $localize`Utilisateurs`, value: plural(library.userCount, $localize`utilisateur`, $localize`utilisateurs`) },
        ...(library.contentRuntimeMs > 0 ? [{ label: $localize`Durée du contenu`, value: $localize`${formatDuration(library.contentRuntimeMs)}:duration: de contenu` }] : []),
        ...(library.sizeBytes > 0 ? [{ label: $localize`Taille`, value: formatBytes(library.sizeBytes) }] : []),
      ],
      last: library.lastWatchedAt
        ? { title: library.lastWatchedTitle ?? '—', when: formatRelativeTime(library.lastWatchedAt) }
        : null,
    }));
  });

  protected readonly summary = computed(() => {
    if (!this.libraries.hasValue()) return $localize`Chargement des bibliothèques…`;
    const shown = displayedLibraries(this.libraries.value().items);
    const size = shown.reduce((sum, library) => sum + library.sizeBytes, 0);
    return `${plural(shown.length, $localize`bibliothèque`, $localize`bibliothèques`)} · ${formatBytes(size)}`;
  });
}
