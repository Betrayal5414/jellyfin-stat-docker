import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { Poster, blurhashToDataUrl } from './poster';

describe('Poster', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [Poster], providers: provideTestOptimus() }));

  async function render(inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent(Poster);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('affiche l’image avec son texte alternatif, sans violation AXE', async () => {
    const { element } = await render({ src: 'images/film.jpg', alt: 'Affiche de Film exemple' });
    expect(element.querySelector('img')?.getAttribute('alt')).toBe('Affiche de Film exemple');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('remplace une affiche absente par une icône, avec son texte alternatif', async () => {
    const { element } = await render({ alt: 'Affiche de Film exemple' });
    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('.ti-photo-off')).not.toBeNull();
    expect(element.textContent).toContain('Affiche de Film exemple');
  });

  it('remplace une affiche en échec par une icône', async () => {
    const { fixture, element } = await render({ src: 'images/introuvable.jpg', alt: 'Affiche de Film supprimé' });
    element.querySelector('img')!.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('.ti-photo-off')).not.toBeNull();
    expect(element.textContent).toContain('Affiche de Film supprimé');
  });

  it('ignore un blurhash invalide', () => {
    expect(blurhashToDataUrl(null)).toBeNull();
    expect(blurhashToDataUrl('pas-un-blurhash')).toBeNull();
  });
});
