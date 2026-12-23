import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { TopUserEntryDto } from '@contracts';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { RankedUsers } from './ranked-users';

const MINUTE = 60_000;
const entry = (id: string, name: string, watchCount: number): TopUserEntryDto => ({
  user: { id: id.padEnd(32, '0'), name, primaryImageTag: null, archived: false },
  watchCount, totalPlayMs: watchCount * 45 * MINUTE, completedCount: 0, itemCount: watchCount, lastWatchedAt: null,
});

describe('RankedUsers', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [RankedUsers], providers: [provideRouter([]), ...provideTestOptimus()] }));

  async function render(items: TopUserEntryDto[]) {
    const fixture = TestBed.createComponent(RankedUsers);
    fixture.componentRef.setInput('items', items);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('classe les utilisateurs avec un lien vers leur fiche, sans violation AXE', async () => {
    const element = await render([entry('b2', 'Bruno', 2), entry('b1', 'Alice', 1)]);
    const items = [...element.querySelectorAll('ol li')];
    expect(items.map((item) => item.querySelector('a')?.textContent)).toEqual(['Bruno', 'Alice']);
    expect(items[0]?.querySelector('a')?.getAttribute('href')).toBe(`/utilisateurs/${'b2'.padEnd(32, '0')}`);
    expect(items[0]?.textContent).toContain('2 visionnages · 1 h 30');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('affiche le message vide', async () => {
    expect((await render([])).textContent).toContain('Aucun visionnage sur cette période.');
  });
});
