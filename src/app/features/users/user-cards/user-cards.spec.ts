import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { UserListEntryDto } from '@contracts';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { ALICE, userList } from '../../../../testing/users-fixtures';
import { UserCards, sortUsers } from './user-cards';

const names = (rows: readonly UserListEntryDto[]) => rows.map((row) => row.user.name);

describe('utilisateurs sur téléphone : une fiche par utilisateur', () => {
  const { items } = userList();

  async function render(inputs: Record<string, unknown> = {}) {
    TestBed.configureTestingModule({ imports: [UserCards], providers: [provideRouter([]), ...provideTestOptimus()] });
    const fixture = TestBed.createComponent(UserCards);
    for (const [name, value] of Object.entries({ rows: items, ...inputs })) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const cards = () => [...element.querySelectorAll<HTMLElement>('li')];
    return { fixture, element, cards };
  }

  it('montre tous les chiffres, le rang et le lien vers la fiche, sans violation AXE', async () => {
    const { element, cards } = await render();
    expect(cards()).toHaveLength(3);
    const alice = cards()[0]!;
    expect(alice.querySelector('a')?.textContent).toBe('Alice');
    expect(alice.querySelector('a')?.getAttribute('href')).toBe(`/utilisateurs/${ALICE}`);
    expect(alice.textContent).toContain('Administrateur');
    expect(alice.textContent).toContain('n° 1');
    const figures = [...alice.querySelectorAll('dl > div')].map((figure) => [figure.querySelector('dt')?.textContent, figure.querySelector('dd')?.textContent]);
    expect(figures).toEqual([['Temps', '4 h 21'], ['Visionnages', '3'], ['Terminés', '2'], ['Médias', '3']]);

    // Rien sur la période : ni chiffres, ni rang.
    const last = cards()[2]!;
    expect(last.textContent).toContain('Archivé');
    expect(last.textContent).toContain('Aucune lecture sur la période');
    expect(last.textContent).not.toContain('n°');
    expect(last.querySelector('dl')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('trie : chiffres du plus grand au plus petit, nom alphabétique, sans lecture en dernier', () => {
    const [alice, bob, carl] = names(items);
    expect(names(sortUsers(items, 'totalPlayMs'))).toEqual([alice, bob, carl]);
    expect(names(sortUsers(items, 'watchCount'))).toEqual([bob, alice, carl]);
    expect(names(sortUsers([...items].reverse(), 'name'))).toEqual([...names(items)].sort((a, b) => a.localeCompare(b, 'fr')));
    const dated = [
      { ...items[0]!, lastWatchedAt: null },
      { ...items[1]!, lastWatchedAt: '2026-11-01T10:00:00.000Z' },
      { ...items[2]!, lastWatchedAt: '2026-12-01T10:00:00.000Z' },
    ];
    expect(names(sortUsers(dated, 'lastWatchedAt'))).toEqual([carl, bob, alice]);
  });

  it('le rang suit les visionnages quand la liste est triée ainsi', async () => {
    const { fixture, cards } = await render();
    fixture.componentInstance.sort.set('watchCount');
    await fixture.whenStable();
    expect(cards()[0]!.querySelector('a')?.textContent).toBe(names(items)[1]);
    expect(cards()[0]!.textContent).toContain('n° 1');
  });

  it('chargement, puis liste vide', async () => {
    const { fixture, element } = await render({ rows: [], loading: true });
    expect(element.querySelector('p-skeleton')).not.toBeNull();
    fixture.componentRef.setInput('loading', false);
    await fixture.whenStable();
    expect(element.textContent).toContain('Aucun utilisateur connu');
    expect(element.querySelector('p-select')).toBeNull();
  });
});
