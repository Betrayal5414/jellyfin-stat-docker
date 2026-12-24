import { describe, expect, it } from 'vitest';
import { seasonName } from '../../../src/services/stats/stats-query.service.js';

describe('nom d’une saison', () => {
  it('garde le nom de Jellyfin', () => {
    expect(seasonName('Saison 2', 2)).toEqual({ name: 'Saison 2' });
  });

  it('calcule un nom anglais et son code, traduit par l’interface', () => {
    expect(seasonName(null, 2)).toEqual({ name: 'Season 2', placeholder: 'season' });
    expect(seasonName(null, null)).toEqual({ name: 'Other episodes', placeholder: 'otherEpisodes' });
  });
});
