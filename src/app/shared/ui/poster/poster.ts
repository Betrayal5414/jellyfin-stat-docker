import { NgOptimizedImage } from '@angular/common';
import { Component, computed, input, signal } from '@angular/core';
import { decode } from 'blurhash';

/** Taille de décodage de l'aperçu flou (petite : l'image est agrandie par le navigateur). */
const PREVIEW_WIDTH = 24;
const PREVIEW_HEIGHT = 36;

/**
 * Aperçu flou d'une image, calculé à partir de son « blurhash » (fourni par Jellyfin).
 * Renvoie une image PNG en `data:`, ou `null` si le blurhash est invalide ou si le navigateur ne
 * sait pas dessiner (tests sans canvas).
 */
export function blurhashToDataUrl(hash: string | null | undefined, doc: Document = document): string | null {
  if (!hash) return null;
  try {
    const pixels = decode(hash, PREVIEW_WIDTH, PREVIEW_HEIGHT);
    const canvas = doc.createElement('canvas');
    canvas.width = PREVIEW_WIDTH;
    canvas.height = PREVIEW_HEIGHT;
    const context = canvas.getContext('2d');
    if (!context) return null;
    const image = context.createImageData(PREVIEW_WIDTH, PREVIEW_HEIGHT);
    image.data.set(pixels);
    context.putImageData(image, 0, 0);
    return canvas.toDataURL();
  } catch {
    return null;
  }
}

/**
 * Affiche d'un média : aperçu flou pendant le chargement, puis l'image ; icône neutre si l'image
 * manque ou ne se charge pas (média supprimé de Jellyfin, par exemple). Composant maison : l'image
 * d'Optimus (p-image) ne gère ni l'aperçu flou ni NgOptimizedImage.
 */
@Component({
  selector: 'app-poster',
  imports: [NgOptimizedImage],
  templateUrl: './poster.html',
  styleUrl: './poster.css',
})
export class Poster {
  /** Adresse de l'image (relais d'images du backend), largeur déjà choisie dans l'adresse. */
  readonly src = input<string | null>(null);
  readonly blurhash = input<string | null>(null);
  /** Texte alternatif ; vide si l'image est décorative (titre affiché à côté). */
  readonly alt = input('');
  /** Proportions (affiche : 2/3 ; vignette d'épisode : 16/9). */
  readonly ratio = input('2 / 3');
  /** Coins arrondis ; `false` pour une image en tête de carte, que la carte découpe elle-même. */
  readonly rounded = input(true);
  /**
   * Mise en avant (survol de la vignette qui la contient) : voile clair et léger zoom de l'image.
   * Pilotée par le parent, car un lien étendu à toute la vignette recouvre l'affiche.
   */
  readonly highlighted = input(false);

  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  protected readonly preview = computed(() => blurhashToDataUrl(this.blurhash()));
}
