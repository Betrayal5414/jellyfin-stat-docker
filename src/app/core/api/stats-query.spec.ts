import { autoGranularity, availableGranularities, barCount, reportParams, usefulGranularities } from './stats-query';

describe('paramètres des rapports', () => {
  it('n’envoie que les filtres choisis', () => {
    expect(reportParams({ period: { from: '2026-11-01', to: '2026-11-30' }, libraryId: null, userId: 'u1', mediaType: 'Movie' })).toEqual({
      from: '2026-11-01', to: '2026-11-30', userId: 'u1', mediaType: 'Movie',
    });
    expect(reportParams({ period: { from: null, to: null, since: '2026-11-23T12:00:00.000Z' }, libraryId: 'l1', userId: null, mediaType: null })).toEqual({
      since: '2026-11-23T12:00:00.000Z', libraryId: 'l1',
    });
  });

  it('propose les granularités possibles selon la durée (1 000 périodes au plus)', () => {
    const today = '2026-11-24';
    expect(availableGranularities({ from: null, to: null, since: '2026-11-23T12:00:00Z' }, null, today)).toEqual(['hour', 'day']);
    expect(availableGranularities({ from: '2026-11-24', to: '2026-11-24' }, null, today)).toEqual(['hour', 'day', 'week', 'month', 'year']);
    expect(availableGranularities({ from: '2026-10-26', to: today }, null, today)).toEqual(['day', 'week', 'month', 'year']);
    // « Tout » depuis 2020 : plus de 1 000 jours, le jour n'est plus proposé.
    expect(availableGranularities({ from: null, to: null }, '2020-01-01', today)).toEqual(['week', 'month', 'year']);
    expect(availableGranularities({ from: null, to: null }, null, today)).toEqual(['hour', 'day', 'week', 'month', 'year']);
  });

  it('compte les barres d’une période selon le découpage', () => {
    expect(barCount('2026-11-19', '2026-11-25', 'day')).toBe(7);
    expect(barCount('2026-10-27', '2026-11-25', 'week')).toBe(5);
    expect(barCount('2025-11-26', '2026-11-25', 'month')).toBe(13);
    expect(barCount('2022-12-01', '2026-11-25', 'year')).toBe(5);
    expect(barCount('2026-11-25', '2026-11-25', 'hour')).toBe(24);
  });

  it('« Barres » : propose les découpages utiles (3 à 400 barres) et choisit en « Auto » le plus fin sous 50 barres (26 semaines)', () => {
    const today = '2026-11-25';
    const week = { from: '2026-11-19', to: today };
    const month = { from: '2026-10-27', to: today };
    const year = { from: '2025-11-26', to: today };
    const all = { from: null, to: null };
    // 7 jours : seul « Jours » est utile (Semaine, Mois et Année donneraient une ou deux barres).
    expect(usefulGranularities(week, null, today)).toEqual(['day']);
    expect(autoGranularity(week, null, today)).toBe('day');
    expect(usefulGranularities(month, null, today)).toEqual(['day', 'week']);
    expect(autoGranularity(month, null, today)).toBe('day');
    expect(usefulGranularities(year, null, today)).toEqual(['day', 'week', 'month']);
    expect(autoGranularity(year, null, today)).toBe('month');
    // « 12 mois » un 1er décembre (du 1er janvier : 48 semaines) : par mois, pas par semaine.
    expect(autoGranularity({ from: '2026-01-01', to: '2026-12-01' }, null, '2026-12-01')).toBe('month');
    // Semaines jusqu'à six mois (26 barres), mois au-delà ; jours jusqu'à 50.
    expect(autoGranularity({ from: '2026-06-04', to: '2026-12-01' }, null, '2026-12-01')).toBe('week');
    expect(autoGranularity({ from: '2026-05-01', to: '2026-12-01' }, null, '2026-12-01')).toBe('month');
    expect(autoGranularity({ from: '2026-10-13', to: '2026-12-01' }, null, '2026-12-01')).toBe('day');
    // « Tout » depuis déc. 2022 : par mois (48 barres) ; le jour n'est plus proposé au-delà de 1 000 jours.
    expect(usefulGranularities(all, '2022-12-01', today)).toEqual(['week', 'month', 'year']);
    expect(autoGranularity(all, '2022-12-01', today)).toBe('month');
    // 24 h (« depuis ») : par heure.
    expect(usefulGranularities({ from: null, to: null, since: '2026-11-24T12:00:00Z' }, null, today)).toEqual(['hour']);
    expect(autoGranularity({ from: null, to: null, since: '2026-11-24T12:00:00Z' }, null, today)).toBe('hour');
  });
});
