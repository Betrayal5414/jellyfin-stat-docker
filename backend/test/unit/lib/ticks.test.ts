import { describe, expect, it } from 'vitest';
import {
  TICKS_PER_SECOND,
  completionRatio,
  secondsToTicks,
  ticksToMilliseconds,
  ticksToSeconds,
} from '../../../src/lib/ticks.js';

describe('ticks', () => {
  it('convertit les ticks en secondes et millisecondes', () => {
    expect(ticksToSeconds(36_458_880_000)).toBe(3645);
    expect(ticksToMilliseconds(36_458_880_000)).toBe(3_645_888);
  });

  it('conserve une lecture très courte (2 s)', () => {
    expect(ticksToSeconds(secondsToTicks(2))).toBe(2);
  });

  it('convertit les secondes en ticks', () => {
    expect(secondsToTicks(1)).toBe(TICKS_PER_SECOND);
  });

  it('refuse les valeurs négatives ou non finies', () => {
    expect(() => ticksToSeconds(-1)).toThrow(RangeError);
    expect(() => ticksToMilliseconds(Number.NaN)).toThrow(RangeError);
    expect(() => secondsToTicks(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  describe('completionRatio', () => {
    it('calcule le rapport position / durée', () => {
      expect(completionRatio(92, 100)).toBeCloseTo(0.92);
    });

    it('ne plafonne pas une valeur supérieure à 1', () => {
      expect(completionRatio(110, 100)).toBeCloseTo(1.1);
    });

    it('renvoie null si la durée du média est inconnue ou nulle', () => {
      expect(completionRatio(50, null)).toBeNull();
      expect(completionRatio(50, 0)).toBeNull();
    });
  });
});
