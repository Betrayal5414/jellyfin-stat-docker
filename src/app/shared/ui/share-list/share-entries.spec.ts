import type { ShareSource } from '../../../interfaces/share-source';
import { sessionSources, shareCaption, shareEntries } from './share-entries';

const MINUTE = 60_000;

describe('shareEntries', () => {
  const sources: ShareSource[] = [
    { label: 'Inconnue', count: 50, totalPlayMs: 50 * MINUTE, unknown: true },
    { label: 'Films', count: 2, totalPlayMs: 300 * MINUTE },
    { label: 'Séries', count: 10, totalPlayMs: 200 * MINUTE },
  ];

  it('prend la mesure choisie, trie de la plus grande à la plus petite et met l’inconnu en dernier', () => {
    expect(shareEntries(sources, 'time', 'visionnage').map((entry) => [entry.label, entry.value])).toEqual([
      ['Films', 300 * MINUTE],
      ['Séries', 200 * MINUTE],
      ['Inconnue', 50 * MINUTE],
    ]);
    const byCount = shareEntries(sources, 'count', 'visionnage');
    expect(byCount.map((entry) => [entry.label, entry.value])).toEqual([
      ['Séries', 10],
      ['Films', 2],
      ['Inconnue', 50],
    ]);
    expect(byCount[0]).toEqual({ label: 'Séries', value: 10, detail: '10 visionnages · 3 h 20' });
    expect(byCount[2]!.unknown).toBe(true);
  });

  it('garde l’ordre donné avec sort: false (jours de la semaine)', () => {
    expect(shareEntries(sources, 'time', 'visionnage', { sort: false }).map((entry) => entry.label)).toEqual(['Inconnue', 'Films', 'Séries']);
  });

  it('au-delà de six entrées, garde les cinq premières et regroupe les autres (inconnues comprises), en couleur', () => {
    const many: ShareSource[] = Array.from({ length: 9 }, (_, index) => ({ label: `Appli ${index + 1}`, count: 20 - index, totalPlayMs: MINUTE }));
    const entries = shareEntries([...many, { label: 'Inconnue', count: 1, totalPlayMs: MINUTE, unknown: true }], 'count', 'lecture', { fold: true });
    expect(entries).toHaveLength(6);
    // « Autres » n'est pas une entrée inconnue : il prend la couleur suivante de la palette (la 6ᵉ).
    expect(entries[5]).toEqual({ label: 'Autres (5)', value: 15 + 14 + 13 + 12 + 1, detail: '55 lectures · 5 min' });
    // Six entrées tout juste : rien n'est regroupé.
    expect(shareEntries(many.slice(0, 6), 'count', 'lecture', { fold: true })).toHaveLength(6);
  });

  it('écrit la base des pourcentages et nomme les sessions inconnues', () => {
    expect(shareCaption('time', 'lecture')).toBe('% du temps de visionnage');
    expect(shareCaption('count', 'visionnage')).toBe('% des visionnages');
    expect(shareCaption('count', 'lecture')).toBe('% des lectures');
    expect(sessionSources([{ key: null, sessionCount: 2, totalPlayMs: MINUTE, userCount: 1 }])).toEqual([{ label: 'Inconnue', count: 2, totalPlayMs: MINUTE, unknown: true }]);
  });
});
