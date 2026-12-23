import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { SelectButton } from '@openng/optimus-ui/selectbutton';
import { provideTestOptimus } from '../../../../testing/test-helpers';
import { SelectionPill } from './selection-pill';

@Component({
  imports: [FormsModule, SelectButton, SelectionPill],
  template: `<p-selectbutton appSelectionPill [options]="options" [(ngModel)]="value" ariaLabelledBy="x" />`,
})
class Host {
  readonly options = ['Un', 'Deux', 'Trois'];
  readonly value = signal('Un');
}

/** Boîtes simulées : le sélecteur à (100, 50), chaque option de 80 px de large, décalée de 4 px dans son bouton. */
function fakeBoxes(): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('p-selectbutton')) return new DOMRect(100, 50, 264, 40);
    if (this.matches('.p-togglebutton-content')) {
      const button = this.closest('.p-togglebutton')!;
      const index = [...button.parentElement!.querySelectorAll('.p-togglebutton')].indexOf(button);
      return new DOMRect(104 + index * 88, 54, 80, 32);
    }
    return new DOMRect(0, 0, 0, 0);
  });
}

async function nextFrame(): Promise<void> {
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

describe('SelectionPill', () => {
  afterEach(() => vi.restoreAllMocks());

  async function create() {
    TestBed.configureTestingModule({ imports: [Host], providers: provideTestOptimus() });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const select = fixture.nativeElement.querySelector('p-selectbutton') as HTMLElement;
    return { fixture, select };
  }

  it('donne au sélecteur la classe qui dessine le bandeau et la pastille', async () => {
    const { select } = await create();
    expect(select.classList).toContain('selection-pill');
  });

  it('place la pastille sous l’option choisie, sans glissade au premier affichage', async () => {
    fakeBoxes();
    const { select } = await create();
    // La valeur du formulaire arrive après le premier rendu : la pastille se place à l'image suivante.
    await nextFrame();
    expect(select.style.getPropertyValue('--selection-pill-x')).toBe('4px');
    expect(select.style.getPropertyValue('--selection-pill-y')).toBe('4px');
    expect(select.style.getPropertyValue('--selection-pill-width')).toBe('80px');
    expect(select.style.getPropertyValue('--selection-pill-height')).toBe('32px');
    expect(select.style.getPropertyValue('--selection-pill-opacity')).toBe('1');
    expect(select.classList).not.toContain('selection-pill--still');
  });

  it('fait glisser la pastille vers l’option cliquée', async () => {
    fakeBoxes();
    const { fixture, select } = await create();
    await nextFrame();
    // Une coupure de la transition poserait puis retirerait la classe « --still » : on la guette.
    const classes: string[] = [];
    const watch = new MutationObserver((records) => records.forEach((record) => classes.push(record.oldValue ?? '')));
    watch.observe(select, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
    (select.querySelectorAll('.p-togglebutton')[2] as HTMLElement).click();
    await fixture.whenStable();
    await nextFrame();
    watch.disconnect();
    expect(select.style.getPropertyValue('--selection-pill-x')).toBe('180px');
    expect(classes.some((value) => value.includes('selection-pill--still'))).toBe(false);
  });

  it('mesure à la taille réelle pendant l’ouverture animée d’un menu (parent en transform: scale)', async () => {
    // Parent réduit de moitié : rectangles mesurés deux fois plus petits que la mise en page (528 × 80).
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.matches('p-selectbutton')) return new DOMRect(100, 50, 264, 40);
      if (this.matches('.p-togglebutton-content')) return new DOMRect(104, 54, 80, 32);
      return new DOMRect(0, 0, 0, 0);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(528);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(80);
    const { select } = await create();
    await nextFrame();
    expect(select.style.getPropertyValue('--selection-pill-x')).toBe('8px');
    expect(select.style.getPropertyValue('--selection-pill-width')).toBe('160px');
    expect(select.style.getPropertyValue('--selection-pill-height')).toBe('64px');
  });

  it('cache la pastille quand aucune option n’est choisie', async () => {
    fakeBoxes();
    const { fixture, select } = await create();
    fixture.componentInstance.value.set('');
    await fixture.whenStable();
    await nextFrame();
    expect(select.style.getPropertyValue('--selection-pill-opacity')).toBe('0');
  });
});
