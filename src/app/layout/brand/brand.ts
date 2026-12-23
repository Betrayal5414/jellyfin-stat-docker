import { Component, ElementRef, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Logo } from '../../shared/ui/logo/logo';
import { Wordmark } from '../../shared/ui/wordmark/wordmark';

/** Chute d'une barre quand la marque s'en va (ms). */
export const BRAND_FALL_MS = 200;
/** Écart entre la chute de deux barres voisines (ms). */
export const BRAND_FALL_STEP_MS = 45;
/** Les barres attendent que les points et la courbe se soient effacés pour tomber (ms). */
export const BRAND_FALL_AFTER_CURVE_MS = 140;
/** La courbe commence à se tracer quand les barres sont presque toutes montées (ms après le début). */
export const BRAND_CURVE_DELAY_MS = 420;

/**
 * Marque de la coque : logo et nom, un seul lien vers le tableau de bord. Barre latérale, barre haute
 * (menu réduit) et tiroir en ont chacun une.
 *
 * Effet « égaliseur » (maquettes « Transition du logo », variante « chute puis montée », et « Logos Jellyfin
 * Stat », piste 38 animée), joué par la coque quand la barre latérale se replie ou se déplie : sur la marque
 * qui s'en va, les points rétrécissent et la courbe s'efface, puis les barres retombent une à une, de droite à
 * gauche, et le nom s'efface (`hide`) ; la barre change de taille ; puis sur celle qui arrive, les barres
 * montent une à une avec un petit rebond et le nom apparaît, puis la courbe se trace de gauche à droite et
 * les points apparaissent un à un (`reveal`). Sans `Element.animate` (tests), les deux méthodes ne font rien.
 */
@Component({
  selector: 'app-brand',
  imports: [RouterLink, Logo, Wordmark],
  templateUrl: './brand.html',
  styleUrl: './brand.css',
})
export class Brand {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** Efface points et courbe, fait retomber les barres et efface le nom ; la marque reste ainsi jusqu'au prochain `reveal`. */
  hide(): Promise<void> {
    this.stop();
    const fall: Keyframe[] = [{ transform: 'scaleY(1)' }, { transform: 'scaleY(0)' }];
    const last = this.bars().length - 1;
    const steps = this.barsAndReflections().map(([bar, index]) =>
      this.play(bar, fall, {
        duration: BRAND_FALL_MS,
        delay: BRAND_FALL_AFTER_CURVE_MS + (last - index) * BRAND_FALL_STEP_MS,
        easing: 'ease-in',
        fill: 'forwards',
      }),
    );
    for (const curve of this.curves()) {
      steps.push(this.play(curve, [{ strokeDashoffset: 0 }, { strokeDashoffset: 1.1 }], { duration: 220, easing: 'ease-in', fill: 'forwards' }));
    }
    for (const point of this.points()) {
      steps.push(this.play(point, [{ transform: 'scale(1)' }, { transform: 'scale(0)' }], { duration: 150, easing: 'ease-in', fill: 'forwards' }));
    }
    for (const cut of this.pointCuts()) {
      steps.push(this.play(cut, [{ fillOpacity: 1 }, { fillOpacity: 0 }], { duration: 150, easing: 'ease-in', fill: 'forwards' }));
    }
    const name = this.name();
    if (name) steps.push(this.play(name, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, delay: BRAND_FALL_AFTER_CURVE_MS + 120, fill: 'forwards' }));
    return Promise.all(steps).then(() => undefined);
  }

  /**
   * Fait apparaître la marque après `delay` ms : barres et reflet montent une à une avec le nom, puis la
   * courbe se trace et les points apparaissent. La promesse se résout quand barres et nom sont en place :
   * la courbe finit de se tracer sans retenir la coque.
   */
  reveal(delay: number): Promise<void> {
    this.stop();
    const rise: Keyframe[] = [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1.14)', offset: 0.65 }, { transform: 'scaleY(1)' }];
    const steps = this.barsAndReflections().map(([bar, index]) =>
      this.play(bar, rise, { duration: 360, delay: delay + index * 65, easing: 'ease-out', fill: 'backwards' }),
    );
    const name = this.name();
    if (name) {
      steps.push(this.play(name, [{ opacity: 0, transform: 'translateX(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: delay + 90, easing: 'ease-out', fill: 'backwards' }));
    }
    const curveDelay = delay + BRAND_CURVE_DELAY_MS;
    for (const curve of this.curves()) {
      void this.play(curve, [{ strokeDashoffset: 1.1 }, { strokeDashoffset: 0 }], { duration: 600, delay: curveDelay, easing: 'ease-out', fill: 'backwards' });
    }
    const pop: Keyframe[] = [{ transform: 'scale(0)' }, { transform: 'scale(1.4)', offset: 0.7 }, { transform: 'scale(1)' }];
    const pointDelay = (point: SVGElement) => curveDelay + Number(point.dataset['index'] ?? 0) * 125;
    for (const point of this.points()) {
      void this.play(point, pop, { duration: 300, delay: pointDelay(point), easing: 'ease-out', fill: 'backwards' });
    }
    for (const cut of this.pointCuts()) {
      void this.play(cut, [{ fillOpacity: 0 }, { fillOpacity: 1, offset: 0.5 }, { fillOpacity: 1 }], { duration: 300, delay: pointDelay(cut), fill: 'backwards' });
    }
    return Promise.all(steps).then(() => undefined);
  }

  /** Arrête les animations en cours et rend à la marque son état normal. */
  stop(): void {
    this.host.querySelectorAll('*').forEach((element) => element.getAnimations?.().forEach((animation) => animation.cancel()));
  }

  private bars(): SVGElement[] {
    return [...this.host.querySelectorAll<SVGElement>('.logo__bar')];
  }

  /** Chaque barre et chaque reflet, avec sa place de gauche à droite : un reflet bouge avec sa barre. */
  private barsAndReflections(): [SVGElement, number][] {
    const reflections = [...this.host.querySelectorAll<SVGElement>('.logo__reflection')];
    return [...this.bars().map((bar, index) => [bar, index] as [SVGElement, number]), ...reflections.map((bar, index) => [bar, index] as [SVGElement, number])];
  }

  /** La courbe et sa découpe dans les barres, qui se tracent ensemble. */
  private curves(): SVGElement[] {
    return [...this.host.querySelectorAll<SVGElement>('.logo__curve')];
  }

  /** Les points visibles, chacun avec sa place (`data-index`). */
  private points(): SVGElement[] {
    return [...this.host.querySelectorAll<SVGElement>('.logo__point:not(.logo__point--cut)')];
  }

  /**
   * Les découpes rondes des points, dans le masque. Elles apparaissent et disparaissent par leur opacité,
   * pas par une transformation : Firefox ne redessine pas un masque dont un élément change d'échelle
   * (les découpes y restaient à pleine taille, des trous sombres dans les barres).
   */
  private pointCuts(): SVGElement[] {
    return [...this.host.querySelectorAll<SVGElement>('.logo__point--cut')];
  }

  private name(): HTMLElement | null {
    return this.host.querySelector<HTMLElement>('.brand__name');
  }

  private play(element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Promise<void> {
    if (typeof element.animate !== 'function') return Promise.resolve();
    return element
      .animate(keyframes, options)
      .finished.then(() => undefined)
      .catch(() => undefined);
  }
}
