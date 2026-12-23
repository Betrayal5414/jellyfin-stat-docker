import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from '@angular/core';

/**
 * Pastille glissante des sélecteurs (`p-selectbutton`), maquette « Sélecteurs : glissade de la pastille »,
 * variante « glissade simple » allongée à 350 ms (choix de l'utilisateur, 21/12/2026). Optimus ne prévoit pas cet effet.
 *
 * Les boutons du preset sont transparents ; la classe `selection-pill` (styles.css) donne au sélecteur son
 * bandeau et dessine sous les libellés une pastille (`::before`) au fond teinté par l'accent. La directive
 * place la pastille sous l'option choisie (variables `--selection-pill-*`) : elle glisse quand le choix
 * change (350 ms), se place sans glisser au premier affichage et quand la taille change (téléphone, retour
 * à la ligne, police chargée). Le choix est suivi sur la classe `p-togglebutton-checked` des boutons :
 * formulaires réactifs, `ngModel` ou clavier, tout passe par là.
 */
@Directive({
  selector: 'p-selectbutton[appSelectionPill]',
  host: { class: 'selection-pill' },
})
export class SelectionPill {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private chosen: Element | null = null;
  private frame = 0;
  private mutations?: MutationObserver;
  private resizes?: ResizeObserver;

  constructor() {
    afterNextRender(() => this.start());
    inject(DestroyRef).onDestroy(() => {
      this.mutations?.disconnect();
      this.resizes?.disconnect();
      cancelAnimationFrame(this.frame);
    });
  }

  private start(): void {
    // Changement de choix : classes des boutons (les changements de la classe du sélecteur lui-même sont ignorés).
    this.mutations = new MutationObserver((records) => {
      if (records.some((record) => record.target !== this.host)) this.schedule();
    });
    this.mutations.observe(this.host, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    if (typeof ResizeObserver === 'function') {
      this.resizes = new ResizeObserver(() => this.place(false));
      this.resizes.observe(this.host);
    }
    this.place(false);
  }

  /** Un seul placement par image, après la mise à jour des classes par Optimus. */
  private schedule(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.place(true));
  }

  /** Place la pastille sous l'option choisie ; `glide` : la faire glisser si le choix a changé. */
  private place(glide: boolean): void {
    const content = this.host.querySelector('.p-togglebutton-checked .p-togglebutton-content');
    const style = this.host.style;
    if (!content) {
      style.setProperty('--selection-pill-opacity', '0');
      this.chosen = null;
      return;
    }
    const hostBox = this.host.getBoundingClientRect();
    const box = content.getBoundingClientRect();
    // Sélecteur caché (onglet fermé…) : rien à mesurer, l'observateur de taille le replacera à l'affichage.
    if (!hostBox.width || !hostBox.height || !box.width) return;
    // Mesures ramenées à l'échelle de la mise en page : un parent en cours d'animation (ouverture d'un
    // p-popover en `transform: scale`) réduit les rectangles mesurés, pas la taille réelle des boutons.
    const scaleX = this.host.offsetWidth ? hostBox.width / this.host.offsetWidth : 1;
    const scaleY = this.host.offsetHeight ? hostBox.height / this.host.offsetHeight : 1;
    const slide = glide && this.chosen !== null && this.chosen !== content;
    this.host.classList.toggle('selection-pill--still', !slide);
    style.setProperty('--selection-pill-x', `${(box.left - hostBox.left) / scaleX - this.host.clientLeft}px`);
    style.setProperty('--selection-pill-y', `${(box.top - hostBox.top) / scaleY - this.host.clientTop}px`);
    style.setProperty('--selection-pill-width', `${box.width / scaleX}px`);
    style.setProperty('--selection-pill-height', `${box.height / scaleY}px`);
    style.setProperty('--selection-pill-opacity', '1');
    if (!slide) {
      // Placement sans glissade : le style est appliqué tant que la transition est coupée, puis elle revient.
      void this.host.offsetWidth;
      this.host.classList.remove('selection-pill--still');
    }
    this.chosen = content;
  }
}
