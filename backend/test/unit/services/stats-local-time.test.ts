import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonthsToMonthStart,
  daysBetweenInclusive,
  enumerateHours,
  enumeratePeriods,
  isoWeekKey,
  isValidLocalDate,
  isValidTimeZone,
  localParts,
  nextLocalTime,
  zonedTimeToUtc,
} from '../../../src/services/stats/local-time.js';

const PARIS = 'Europe/Paris';

describe('dates locales des statistiques', () => {
  it('reconnaît les fuseaux IANA et refuse les autres', () => {
    expect(isValidTimeZone('Europe/Paris')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('America/Montreal')).toBe(true);
    expect(isValidTimeZone('Europe/Lyon')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone('+02:00')).toBe(false);
  });

  it('valide les dates AAAA-MM-JJ du calendrier', () => {
    expect(isValidLocalDate('2026-11-23')).toBe(true);
    expect(isValidLocalDate('2028-02-29')).toBe(true);
    expect(isValidLocalDate('2026-02-29')).toBe(false);
    expect(isValidLocalDate('2026-13-01')).toBe(false);
    expect(isValidLocalDate('23/11/2026')).toBe(false);
    expect(isValidLocalDate('2026-1-5')).toBe(false);
  });

  it('attribue une lecture de fin de soirée au bon jour local (UTC+1 en hiver)', () => {
    // 23 h 30 UTC le 23/11 = 0 h 30 le 24/11 à Paris.
    expect(localParts(new Date('2026-11-23T23:30:00Z'), PARIS)).toEqual({
      date: '2026-11-24',
      week: '2026-W48',
      month: '2026-11',
      year: 2026,
      hour: 0,
      dow: 2,
    });
    // Même instant en UTC : encore le 23 (lundi).
    expect(localParts(new Date('2026-11-23T23:30:00Z'), 'UTC')).toMatchObject({ date: '2026-11-23', hour: 23, dow: 1 });
  });

  it("gère le passage à l'heure d'été (29/03/2026) et à l'heure d'hiver (25/10/2026)", () => {
    // 00 h 59 UTC = 01 h 59 (UTC+1) ; 01 h 00 UTC = 03 h 00 (UTC+2) : 2 h n'existe pas.
    expect(localParts(new Date('2026-03-29T00:59:00Z'), PARIS).hour).toBe(1);
    expect(localParts(new Date('2026-03-29T01:00:00Z'), PARIS).hour).toBe(3);
    // 00 h 30 UTC = 02 h 30 (UTC+2) ; 01 h 30 UTC = 02 h 30 (UTC+1) : 2 h existe deux fois.
    expect(localParts(new Date('2026-10-25T00:30:00Z'), PARIS).hour).toBe(2);
    expect(localParts(new Date('2026-10-25T01:30:00Z'), PARIS).hour).toBe(2);
    expect(localParts(new Date('2026-10-25T01:30:00Z'), PARIS).date).toBe('2026-10-25');
  });

  it('calcule les semaines ISO aux changements d’année', () => {
    expect(isoWeekKey('2026-01-01')).toBe('2026-W01'); // jeudi
    expect(isoWeekKey('2027-01-01')).toBe('2026-W53'); // vendredi : semaine 53 de 2026
    expect(isoWeekKey('2027-01-04')).toBe('2027-W01'); // lundi
    expect(isoWeekKey('2024-12-30')).toBe('2025-W01'); // lundi : semaine 1 de 2025
    expect(isoWeekKey('2026-11-23')).toBe('2026-W48');
  });

  it('additionne jours et mois sans dépendre du fuseau', () => {
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonthsToMonthStart('2026-11-23', -11)).toBe('2025-12-01');
    expect(daysBetweenInclusive('2026-11-01', '2026-11-30')).toBe(30);
    expect(daysBetweenInclusive('2026-03-28', '2026-03-30')).toBe(3);
  });

  it('énumère toutes les périodes, bornes incluses', () => {
    expect(enumeratePeriods('2026-11-28', '2026-12-02', 'day')).toEqual(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
    expect(enumeratePeriods('2026-11-25', '2026-12-08', 'week')).toEqual(['2026-W48', '2026-W49', '2026-W50']);
    expect(enumeratePeriods('2026-12-28', '2027-01-04', 'week')).toEqual(['2026-W53', '2027-W01']);
    expect(enumeratePeriods('2026-11-15', '2027-02-01', 'month')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(enumeratePeriods('2024-06-01', '2026-01-01', 'year')).toEqual(['2024', '2025', '2026']);
    expect(enumeratePeriods('2026-11-23', '2026-11-23', 'day')).toEqual(['2026-11-23']);
  });

  it('convertit une heure locale en instant UTC, y compris les jours de changement d’heure', () => {
    expect(zonedTimeToUtc('2026-11-24', 4, PARIS).toISOString()).toBe('2026-11-24T03:00:00.000Z');
    expect(zonedTimeToUtc('2026-07-01', 4, PARIS).toISOString()).toBe('2026-07-01T02:00:00.000Z');
    expect(zonedTimeToUtc('2026-03-29', 4, PARIS).toISOString()).toBe('2026-03-29T02:00:00.000Z');
    expect(zonedTimeToUtc('2026-10-25', 4, PARIS).toISOString()).toBe('2026-10-25T03:00:00.000Z');
    // 2 h 30 n'existe pas le 29/03 : on obtient l'instant juste après le saut (3 h 30).
    expect(localParts(zonedTimeToUtc('2026-03-29', 2, PARIS), PARIS).hour).toBe(3);
  });

  it('programme la prochaine reconstruction à 4 h, heure locale', () => {
    expect(nextLocalTime(new Date('2026-11-23T17:00:00Z'), 4, PARIS).toISOString()).toBe('2026-11-24T03:00:00.000Z');
    expect(nextLocalTime(new Date('2026-11-24T01:00:00Z'), 4, PARIS).toISOString()).toBe('2026-11-24T03:00:00.000Z');
    // Exactement à 4 h : la suivante est le lendemain.
    expect(nextLocalTime(new Date('2026-11-24T03:00:00Z'), 4, PARIS).toISOString()).toBe('2026-11-25T03:00:00.000Z');
  });

  it('énumère les heures locales, y compris les jours de changement d’heure', () => {
    expect(enumerateHours(new Date('2026-11-22T22:30:00Z'), new Date('2026-11-23T01:10:00Z'), PARIS)).toEqual([
      '2026-11-22T23', '2026-11-23T00', '2026-11-23T01', '2026-11-23T02',
    ]);
    // 29/03 : 2 h n'existe pas.
    expect(enumerateHours(new Date('2026-03-28T23:00:00Z'), new Date('2026-03-29T02:00:00Z'), PARIS)).toEqual([
      '2026-03-29T00', '2026-03-29T01', '2026-03-29T03', '2026-03-29T04',
    ]);
    // 25/10 : 2 h existe deux fois, une seule période.
    expect(enumerateHours(new Date('2026-10-24T23:00:00Z'), new Date('2026-10-25T02:00:00Z'), PARIS)).toEqual([
      '2026-10-25T01', '2026-10-25T02', '2026-10-25T03',
    ]);
  });
});
