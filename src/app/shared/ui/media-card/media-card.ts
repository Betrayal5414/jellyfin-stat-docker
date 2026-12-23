import { Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { StatsMediaRefDto } from '@contracts';
import { Tag } from '@openng/optimus-ui/tag';
import { itemImageUrl } from '../../../core/api/stats-query';
import { mediaRoute } from '../../media-route';
import { Poster } from '../poster/poster';

/**
 * Vignette d'un film ou d'une série (grilles du catalogue, « les plus regardés ») : affiche, titre
 * (lien vers la fiche, étendu à toute la vignette), année, ligne de chiffres. Un média supprimé de
 * Jellyfin garde une affiche neutre (pas de requête d'image) et l'étiquette « Supprimé ».
 */
@Component({
  selector: 'app-media-card',
  imports: [Poster, RouterLink, Tag],
  templateUrl: './media-card.html',
  styleUrl: './media-card.css',
  host: { '(mouseenter)': 'hovered.set(true)', '(mouseleave)': 'hovered.set(false)' },
})
export class MediaCard {
  readonly media = input.required<StatsMediaRefDto>();
  /** Ligne de chiffres sous le titre (ex. « 12 visionnages · 8 h 05 »). */
  readonly meta = input('');

  /** Survol de la vignette : l'affiche s'éclaircit et zoome, le titre passe en couleur d'accent. */
  protected readonly hovered = signal(false);
  protected readonly deleted = computed(() => this.media().isPlaceholder || this.media().archived);
  protected readonly imageUrl = computed(() => {
    const media = this.media();
    return media.isPlaceholder ? null : itemImageUrl(media.id, media.primaryImageTag, 240);
  });
  protected readonly route = computed(() => mediaRoute(this.media()));
}
