import { Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { RecentlyAddedItemDto } from '@contracts';
import type { ButtonProps } from '@openng/optimus-ui/types/button';
import type { CarouselResponsiveOptions } from '@openng/optimus-ui/types/carousel';
import { Carousel } from '@openng/optimus-ui/carousel';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { itemImageUrl } from '../../../core/api/stats-query';
import { mediaRoute } from '../../../shared/media-route';
import { RelativeTimePipe } from '../../../shared/pipes/format.pipes';
import { Poster } from '../../../shared/ui/poster/poster';

/** Nombre d'ajouts chargés : trois pages de six affiches dans le carrousel. */
export const RECENTLY_ADDED_LIMIT = 18;

/**
 * Carrousel d'affiches (p-carousel) des médias récemment ajoutés, six par page (trois sur téléphone) ;
 * un épisode montre l'affiche de sa série. Chaque affiche mène à la fiche du film ou de la série (lien étendu à toute la vignette),
 * avec le même survol que les vignettes de médias : affiche éclaircie et zoomée, titre en accent.
 */
@Component({
  selector: 'app-recently-added',
  imports: [Carousel, Poster, RouterLink, Skeleton, RelativeTimePipe],
  templateUrl: './recently-added.html',
  styleUrl: './recently-added.css',
})
export class RecentlyAdded {
  readonly items = input<readonly RecentlyAddedItemDto[]>([]);
  readonly loading = input(false);
  readonly emptyMessage = input($localize`Rien de nouveau.`);
  /**
   * Nom du carrousel (une région pour les lecteurs d'écran). Il doit différer du titre de la carte,
   * elle aussi une région : deux régions ne portent pas le même nom.
   */
  readonly carouselLabel = input($localize`Carrousel des ajouts récents`);

  /** Copie modifiable pour p-carousel (son entrée `value` n'accepte pas de tableau en lecture seule). */
  protected readonly rows = computed(() => [...this.items()]);
  /** Sous 640 px de fenêtre (téléphone), trois affiches par page au lieu de six. */
  protected readonly responsiveOptions: CarouselResponsiveOptions[] = [{ breakpoint: '639px', numVisible: 3, numScroll: 3 }];
  /**
   * Flèches : p-carousel pose leur nom sur l'enveloppe `p-button`, pas sur le bouton lui-même ;
   * `ariaLabel` dans les options du bouton le pose sur le vrai bouton.
   */
  protected readonly prevButtonProps: ButtonProps = { severity: 'secondary', text: true, rounded: true, ariaLabel: $localize`Affiches précédentes` };
  protected readonly nextButtonProps: ButtonProps = { severity: 'secondary', text: true, rounded: true, ariaLabel: $localize`Affiches suivantes` };

  /** Vignette survolée (son affiche est mise en avant). */
  protected readonly hovered = signal<string | null>(null);

  /** Fiche du film, ou de la série d'un épisode. */
  protected route(item: RecentlyAddedItemDto): string[] | null {
    return mediaRoute({ id: item.id, type: item.type, seriesId: item.series?.id ?? null }, { episodeToSeries: true });
  }

  protected imageUrl(item: RecentlyAddedItemDto): string {
    return item.series ? itemImageUrl(item.series.id, item.series.primaryImageTag) : itemImageUrl(item.id, item.primaryImageTag);
  }

  protected caption(item: RecentlyAddedItemDto): string {
    return item.series ? `${item.series.name} — ${item.name}` : item.name;
  }
}
