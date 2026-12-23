import { describe, expect, it } from 'vitest';
import { competitionRanks } from '../../../src/services/stats/ranking.js';

describe('classement des utilisateurs', () => {
  it('classe de la plus grande valeur à la plus petite, sans changer l’ordre d’entrée', () => {
    expect(competitionRanks([5, 30, 12])).toEqual([3, 1, 2]);
  });

  it('donne le même rang aux ex aequo et décale le suivant', () => {
    expect(competitionRanks([10, 10, 5, 10, 1])).toEqual([1, 1, 4, 1, 5]);
  });

  it('ne classe pas les valeurs nulles', () => {
    expect(competitionRanks([0, 7, 0, 3])).toEqual([null, 1, null, 2]);
    expect(competitionRanks([0, 0])).toEqual([null, null]);
    expect(competitionRanks([])).toEqual([]);
  });
});
