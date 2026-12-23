import { Component, input } from '@angular/core';
import {
  LOGO_BARS,
  LOGO_CURVE,
  LOGO_CURVE_WIDTH,
  LOGO_CUT_RADIUS,
  LOGO_CUT_WIDTH,
  LOGO_POINTS,
  LOGO_POINT_RADIUS,
  LOGO_REFLECTIONS,
  LOGO_REFLECTION_OPACITY,
} from '../../../core/theme/logo-geometry';

let nextId = 0;

/**
 * Logo de l'interface (« Reflet et temps total ») : cinq barres et leur reflet dans la couleur principale du
 * thème (`--p-primary-color` : nuance 400 en sombre, 500 en clair, accent d'un thème d'éditeur compris), et
 * la courbe du temps total avec ses points dans la couleur du texte (`--p-text-color`). Décoratif : le nom de
 * l'application est toujours écrit à côté ou dessous.
 */
@Component({
  selector: 'app-logo',
  templateUrl: './logo.html',
  styleUrl: './logo.css',
  host: { 'aria-hidden': 'true', '[style.width.px]': 'size()', '[style.height.px]': 'size()' },
})
export class Logo {
  /** Côté du logo, en pixels. */
  readonly size = input(32);

  /** Identifiant du masque, propre à chaque logo de la page (coque, tiroir, pages publiques). */
  protected readonly maskId = `logo-cut-${nextId++}`;
  protected readonly bars = LOGO_BARS;
  protected readonly reflections = LOGO_REFLECTIONS;
  protected readonly reflectionOpacity = LOGO_REFLECTION_OPACITY;
  protected readonly curve = LOGO_CURVE;
  protected readonly points = LOGO_POINTS;
  protected readonly curveWidth = LOGO_CURVE_WIDTH;
  protected readonly pointRadius = LOGO_POINT_RADIUS;
  protected readonly cutWidth = LOGO_CUT_WIDTH;
  protected readonly cutRadius = LOGO_CUT_RADIUS;
}
