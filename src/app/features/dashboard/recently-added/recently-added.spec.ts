import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { RecentlyAddedItemDto } from '@contracts';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { RecentlyAdded } from './recently-added';

const movie: RecentlyAddedItemDto = {
  id: 'c7'.padEnd(32, '0'), name: 'Nouveau film', type: 'Movie', indexNumber: null, parentIndexNumber: null,
  productionYear: 2026, dateCreated: '2026-11-22T10:00:00.000Z', libraryId: null, primaryImageTag: 'abc', primaryBlurhash: null, series: null,
};
const episode: RecentlyAddedItemDto = {
  id: 'e7'.padEnd(32, '0'), name: 'Pilote', type: 'Episode', indexNumber: 1, parentIndexNumber: 1,
  productionYear: 2026, dateCreated: '2026-11-22T10:00:00.000Z', libraryId: null, primaryImageTag: null, primaryBlurhash: null,
  series: { id: 'd7'.padEnd(32, '0'), name: 'Nouvelle série', primaryImageTag: 'xyz', primaryBlurhash: null },
};

describe('RecentlyAdded', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [RecentlyAdded], providers: [provideRouter([]), ...provideTestOptimus()] }));

  async function render(items: RecentlyAddedItemDto[]) {
    const fixture = TestBed.createComponent(RecentlyAdded);
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('emptyMessage', 'Aucun film ajouté récemment.');
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('montre un film avec son année, et un épisode avec sa série et son numéro, sans violation AXE', async () => {
    const element = await render([movie, episode]);
    // Titre et détails sont deux paragraphes : leurs textes sont réunis par une espace.
    const tiles = [...element.querySelectorAll('.tile')].map((tile) =>
      [...tile.querySelectorAll('p')].map((paragraph) => paragraph.textContent?.replace(/\s+/g, ' ').trim()).join(' '),
    );
    expect(tiles[0]).toMatch(/^Nouveau film 2026 · /);
    expect(tiles[1]).toMatch(/^Nouvelle série S1 · É1 · /);
    // L'épisode montre l'affiche de sa série.
    expect(element.querySelectorAll('img')[1]?.getAttribute('src')).toContain(`images/items/${'d7'.padEnd(32, '0')}/Primary`);
    // Le film mène à sa fiche, l'épisode à celle de sa série.
    expect([...element.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([`/films/${'c7'.padEnd(32, '0')}`, `/series/${'d7'.padEnd(32, '0')}`]);
    // Carrousel nommé, flèches nommées sur le vrai bouton (pas sur l'enveloppe p-button).
    expect(element.querySelector('p-carousel')?.getAttribute('aria-label')).toBe('Carrousel des ajouts récents');
    expect([...element.querySelectorAll('p-carousel button[aria-label]')].map((button) => button.getAttribute('aria-label'))).toEqual(['Affiches précédentes', 'Affiches suivantes']);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('met l’affiche en avant au survol de la vignette, et seulement pendant le survol', async () => {
    const element = await render([movie, episode]);
    const posters = () => [...element.querySelectorAll('.poster')].map((poster) => poster.classList.contains('poster--highlighted'));
    expect(posters()).toEqual([false, false]);
    element.querySelectorAll('.tile')[1]!.dispatchEvent(new MouseEvent('mouseenter'));
    await TestBed.inject(ApplicationRef).whenStable();
    expect(posters()).toEqual([false, true]);
    element.querySelectorAll('.tile')[1]!.dispatchEvent(new MouseEvent('mouseleave'));
    await TestBed.inject(ApplicationRef).whenStable();
    expect(posters()).toEqual([false, false]);
  });

  it('affiche le message vide choisi par la page', async () => {
    const element = await render([]);
    expect(element.querySelector('p-carousel')).toBeNull();
    expect(element.textContent).toContain('Aucun film ajouté récemment.');
  });
});
