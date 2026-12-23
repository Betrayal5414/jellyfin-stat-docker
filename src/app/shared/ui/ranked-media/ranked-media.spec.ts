import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { TopMediaEntryDto } from '@contracts';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { RankedMedia } from './ranked-media';

const MINUTE = 60_000;
const entry = (id: string, name: string, watchCount: number, isPlaceholder = false): TopMediaEntryDto => ({
  media: { id: id.padEnd(32, '0'), name, type: 'Movie', seriesId: null, indexNumber: null, parentIndexNumber: null, productionYear: 2024, primaryImageTag: 'abc', primaryBlurhash: null, isPlaceholder, archived: false },
  watchCount,
  totalPlayMs: 222 * MINUTE,
  completedCount: 1,
  userCount: 1,
  lastWatchedAt: null,
});

describe('RankedMedia', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [RankedMedia], providers: [provideRouter([]), ...provideTestOptimus()] }));

  async function render(items: TopMediaEntryDto[]) {
    const fixture = TestBed.createComponent(RankedMedia);
    fixture.componentRef.setInput('items', items);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('classe les médias avec leur rang, leurs visionnages et leur temps, sans violation AXE', async () => {
    const element = await render([entry('c1', 'Film un', 2), entry('c2', 'Film deux', 1, true)]);
    const items = [...element.querySelectorAll('ol li')];
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('1. Film un');
    expect(items[0]?.textContent).toContain('2 visionnages · 3 h 42');
    expect(items[1]?.textContent).toContain('1 visionnage ·');
    expect(items[0]?.querySelector('a')?.getAttribute('href')).toBe(`/films/${'c1'.padEnd(32, '0')}`);
    // Média sans fiche Jellyfin : pas d'adresse d'image.
    expect(items[1]?.querySelector('img')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('affiche le message vide d’Optimus quand le classement est vide', async () => {
    const element = await render([]);
    expect(element.querySelector('ol')).toBeNull();
    expect(element.textContent).toContain('Aucun visionnage sur cette période.');
  });
});
