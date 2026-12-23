import { TestBed } from '@angular/core/testing';
import type { StatsTotalsDto } from '@contracts';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { KeyFigures } from './key-figures';

const HOUR = 3_600_000;
const totals: StatsTotalsDto = {
  watchCount: 3676,
  totalPlayMs: 2600 * HOUR,
  completedCount: 1964,
  userCount: 14,
  itemCount: 2050,
  firstWatchedAt: null,
  lastWatchedAt: null,
};

describe('KeyFigures', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [KeyFigures], providers: provideTestOptimus() }));

  async function render(inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent(KeyFigures);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const text = (element: Element) => element.textContent?.replace(/\s+/g, ' ').trim();

  it('affiche les quatre chiffres et la part terminée dans l’anneau, sans violation AXE', async () => {
    const element = await render({ totals });
    expect(element.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('53 % des visionnages terminés');
    expect([...element.querySelectorAll('li')].map(text)).toEqual(['1 964 terminés', '1 712 non terminés']);
    expect([...element.querySelectorAll('p')].map(text)).toEqual([
      'Visionnages',
      '3 676',
      'Temps de visionnage',
      '108 j 8 h',
      'Utilisateurs actifs',
      '14',
      'Médias regardés',
      '2 050',
      'Films et épisodes distincts',
    ]);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('montre un anneau vide et aucune légende sans visionnage', async () => {
    const element = await render({ totals: { ...totals, watchCount: 0, completedCount: 0 } });
    expect(element.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('0 % des visionnages terminés');
    expect(element.querySelector('.completion-ring__value')).toBeNull();
    expect(element.querySelector('ul')).toBeNull();
  });

  it('affiche les chiffres et le libellé fournis par une fiche', async () => {
    const element = await render({
      totals,
      watchLabel: 'Épisodes vus',
      figures: [
        { label: 'Temps de visionnage', value: '5 h 00' },
        { label: 'Spectateurs', value: '2' },
        { label: 'Classement', value: null, hint: 'Aucun visionnage sur la période' },
      ],
    });
    expect([...element.querySelectorAll('p')].map(text)).toEqual([
      'Épisodes vus',
      '3 676',
      'Temps de visionnage',
      '5 h 00',
      'Spectateurs',
      '2',
      'Classement',
      '—',
      'Aucun visionnage sur la période',
    ]);
  });

  it('s’affiche sans carte sur demande', async () => {
    const element = await render({ totals, framed: false });
    expect(element.querySelector('p-card')).toBeNull();
    expect(element.textContent).toContain('108 j 8 h');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('signale le chargement aux lecteurs d’écran', async () => {
    const element = await render({ loading: true });
    expect(element.querySelector('[aria-busy]')?.getAttribute('aria-busy')).toBe('true');
    expect(element.textContent).toContain('Chargement');
    expect(element.querySelector('[role="img"]')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });
});
