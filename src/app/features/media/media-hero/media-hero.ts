import { Component, computed, input, linkedSignal } from '@angular/core';
import type { ItemDetailResponse } from '@contracts';
import { Tag } from '@openng/optimus-ui/tag';
import { itemImageUrl } from '../../../core/api/stats-query';
import { formatDuration } from '../../../shared/pipes/format';
import { Poster } from '../../../shared/ui/poster/poster';
import { activeLocale } from '../../../core/i18n/active-language';

const TICKS_PER_MS = 10_000;
const STATUS_LABELS: Record<string, string> = { Continuing: $localize`:statut d’une série|Série encore diffusée:En cours`, Ended: $localize`:statut d’une série|Série finie:Terminée` };

/** Badge de classification : texte court, explication (bulle d'aide, lecteurs d'écran) et teinte. */
export interface AgeRating {
  label: string;
  title: string;
  tone: 'all' | '10' | '12' | '16' | '18' | 'other';
}

/**
 * Classification française de Jellyfin en badge : « FR-TP » (ou « Tous publics ») → TP, « FR-12 » → 12…
 * Les autres systèmes (PG-13, R…) sont affichés tels quels, sans couleur.
 */
export function ageRating(code: string | null): AgeRating | null {
  if (!code?.trim()) return null;
  const normalized = code.trim().toUpperCase().replace(/^FR-/, '');
  if (normalized === 'TP' || normalized === 'TOUS PUBLICS') return { label: 'TP', title: $localize`Tous publics`, tone: 'all' };
  if (normalized === '10' || normalized === '12' || normalized === '16' || normalized === '18') {
    return { label: normalized, title: $localize`Déconseillé aux moins de ${normalized}:age: ans`, tone: normalized };
  }
  return { label: code.trim(), title: $localize`Classification : ${code.trim()}:code:`, tone: 'other' };
}

/**
 * En-tête d'une fiche, façon plateforme de streaming : fond d'écran assombri, affiche, titre, année,
 * durée, classification, note et genres. Un média supprimé de Jellyfin n'a ni fond ni affiche
 * (aucune requête d'image) : fond neutre et icône de repli, sans image cassée.
 */
@Component({
  selector: 'app-media-hero',
  imports: [Poster, Tag],
  templateUrl: './media-hero.html',
  styleUrl: './media-hero.css',
})
export class MediaHero {
  protected ratingLabel(rating: string): string {
    return $localize`Note du public : ${rating}:rating: sur 10`;
  }

  protected ratingTitle(rating: string): string {
    return $localize`Note du public : ${rating}:rating: / 10`;
  }

  readonly detail = input.required<ItemDetailResponse>();

  protected readonly media = computed(() => this.detail().media);
  protected readonly deleted = computed(() => this.media().isPlaceholder || this.media().archived);
  /** Affiche : celle du média ; pour un épisode, celle de sa série (l'image d'un épisode est une vignette 16/9). */
  protected readonly posterUrl = computed(() => {
    const media = this.media();
    if (media.isPlaceholder) return null;
    const series = media.type === 'Episode' ? this.detail().series : null;
    return series ? itemImageUrl(series.id, null, 320) : itemImageUrl(media.id, media.primaryImageTag, 320);
  });
  /** Fond d'écran ; abandonné s'il ne se charge pas. */
  protected readonly backdropFailed = linkedSignal({ source: () => this.media().id, computation: () => false });
  protected readonly backdropUrl = computed(() => {
    if (this.media().isPlaceholder || this.backdropFailed()) return null;
    const tag = this.detail().backdropImageTag;
    if (tag) return itemImageUrl(this.media().id, tag, 1280, 'Backdrop');
    // Un épisode n'a en général pas de fond : celui de sa série (abandonné s'il n'existe pas).
    const series = this.media().type === 'Episode' ? this.detail().series : null;
    return series ? itemImageUrl(series.id, null, 1280, 'Backdrop') : null;
  });

  /** « 2023 », « 1 h 52 », « Terminée »… (éléments connus seulement ; classification et note à part). */
  protected readonly facts = computed(() => {
    const detail = this.detail();
    const facts: string[] = [];
    if (detail.media.type === 'Episode') {
      if (detail.series) facts.push(detail.series.name);
      const { parentIndexNumber: season, indexNumber: episode } = detail.media;
      if (season !== null && episode !== null) facts.push($localize`Saison ${season}:season: · Épisode ${episode}:episode:`);
    }
    if (detail.media.type === 'Series' && detail.media.productionYear) {
      const end = detail.status === 'Ended' && detail.endDate ? new Date(detail.endDate).getUTCFullYear() : null;
      facts.push(end && end !== detail.media.productionYear ? `${detail.media.productionYear} – ${end}` : String(detail.media.productionYear));
    } else if (detail.media.productionYear) {
      facts.push(String(detail.media.productionYear));
    }
    if ((detail.media.type === 'Movie' || detail.media.type === 'Episode') && detail.runtimeTicks) facts.push(formatDuration(detail.runtimeTicks / TICKS_PER_MS));
    if (detail.status && STATUS_LABELS[detail.status]) facts.push(STATUS_LABELS[detail.status]!);
    return facts;
  });

  /** Classification en badge (« TP » vert, « 12 » orange…) ; `null` si Jellyfin n'en donne pas. */
  protected readonly age = computed(() => ageRating(this.detail().officialRating));

  /** Note du public sur 10 : chiffre et remplissage de chacun des dix crans de la jauge (0 à 1). */
  protected readonly rating = computed(() => {
    const value = this.detail().communityRating;
    if (value === null) return null;
    return {
      label: value.toLocaleString(activeLocale(), { maximumFractionDigits: 1 }),
      cells: Array.from({ length: 10 }, (_, index) => Math.min(1, Math.max(0, value - index))),
    };
  });
}
