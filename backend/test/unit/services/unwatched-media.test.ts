import { describe, expect, it } from 'vitest';
import { monthsBefore } from '../../../src/services/catalog/unwatched-media.js';

describe('médias non regardés : date limite', () => {
  it('recule de N mois, au dernier jour du mois si le jour n’existe pas', () => {
    const before = (date: string, months: number) => monthsBefore(new Date(date), months).toISOString();
    expect(before('2026-12-31T10:00:00.000Z', 12)).toBe('2025-12-31T10:00:00.000Z');
    expect(before('2026-08-31T10:00:00.000Z', 6)).toBe('2026-02-28T10:00:00.000Z');
    expect(before('2026-01-15T10:00:00.000Z', 3)).toBe('2025-10-15T10:00:00.000Z');
  });
});
