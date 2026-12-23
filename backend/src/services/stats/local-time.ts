/**
 * Dates et heures dans le fuseau horaire applicatif, calculées en Node (`Intl`) : on ne dépend pas
 * des tables de fuseaux de MariaDB, dont la présence sur le serveur n’est pas garantie.
 * Les dates locales sont manipulées en texte `AAAA-MM-JJ` (aucune heure, aucun fuseau implicite).
 */

export type Granularity = 'day' | 'week' | 'month' | 'year';

/** Parties d'un instant dans le fuseau applicatif, stockées dans `stat_watches.local_*`. */
export interface LocalParts {
  /** `AAAA-MM-JJ` */
  date: string;
  /** Semaine ISO 8601 : `AAAA-Wss` (l'année est celle de la semaine, pas toujours celle du jour). */
  week: string;
  /** `AAAA-MM` */
  month: string;
  year: number;
  /** 0 à 23 */
  hour: number;
  /** Jour de la semaine ISO : 1 = lundi … 7 = dimanche. */
  dow: number;
}

const DAY_MS = 86_400_000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, format);
  }
  return format;
}

/**
 * Vrai si le fuseau IANA est connu du moteur JavaScript (ex. `Europe/Paris`, `UTC`).
 * Les décalages fixes (`+02:00`), acceptés par les moteurs récents, sont refusés : ils ignorent
 * les changements d'heure.
 */
export function isValidTimeZone(timeZone: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(timeZone)) return false;
  try {
    formatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

interface ZonedFields {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dow: number;
}

function zonedFields(instant: Date, timeZone: string): ZonedFields {
  const parts: Record<string, string> = {};
  for (const part of formatter(timeZone).formatToParts(instant)) parts[part.type] = part.value;
  return {
    year: Number(parts['year']),
    month: Number(parts['month']),
    day: Number(parts['day']),
    hour: Number(parts['hour']),
    minute: Number(parts['minute']),
    second: Number(parts['second']),
    dow: WEEKDAYS[parts['weekday'] ?? ''] ?? 1,
  };
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0');
const formatDate = (year: number, month: number, day: number) => `${pad(year, 4)}-${pad(month)}-${pad(day)}`;

function parseDate(date: string): { year: number; month: number; day: number } {
  const match = DATE_PATTERN.exec(date);
  if (!match) throw new Error(`Date locale invalide : ${date}`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/** Vrai pour une date `AAAA-MM-JJ` qui existe au calendrier (refuse 2026-02-30). */
export function isValidLocalDate(date: string): boolean {
  const match = DATE_PATTERN.exec(date);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

/** Semaine ISO 8601 d'une date locale : la semaine commence le lundi, la semaine 1 contient le premier jeudi. */
export function isoWeekKey(date: string): string {
  const { year, month, day } = parseDate(date);
  const value = new Date(Date.UTC(year, month - 1, day));
  const dow = value.getUTCDay() || 7;
  value.setUTCDate(value.getUTCDate() + 4 - dow);
  const isoYear = value.getUTCFullYear();
  const week = Math.ceil(((value.getTime() - Date.UTC(isoYear, 0, 1)) / DAY_MS + 1) / 7);
  return `${pad(isoYear, 4)}-W${pad(week)}`;
}

/** Date, semaine, mois, année, heure et jour de la semaine d'un instant dans le fuseau donné. */
export function localParts(instant: Date, timeZone: string): LocalParts {
  const fields = zonedFields(instant, timeZone);
  const date = formatDate(fields.year, fields.month, fields.day);
  return {
    date,
    week: isoWeekKey(date),
    month: `${pad(fields.year, 4)}-${pad(fields.month)}`,
    year: fields.year,
    hour: fields.hour,
    dow: fields.dow,
  };
}

/** Date du jour dans le fuseau donné. */
export function localToday(now: Date, timeZone: string): string {
  return localParts(now, timeZone).date;
}

/** Ajoute (ou retire) des jours à une date locale. */
export function addDays(date: string, days: number): string {
  const { year, month, day } = parseDate(date);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return formatDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
}

/** Premier jour du mois, décalé de `months` mois. */
export function addMonthsToMonthStart(date: string, months: number): string {
  const { year, month } = parseDate(date);
  const value = new Date(Date.UTC(year, month - 1 + months, 1));
  return formatDate(value.getUTCFullYear(), value.getUTCMonth() + 1, 1);
}

/** Nombre de jours de `from` à `to` inclus (1 si les deux dates sont égales). */
export function daysBetweenInclusive(from: string, to: string): number {
  const a = parseDate(from);
  const b = parseDate(to);
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / DAY_MS) + 1;
}

/** Clé de période d'une date locale, au format des colonnes `local_*`. */
export function periodKey(date: string, granularity: Granularity): string {
  switch (granularity) {
    case 'day':
      return date;
    case 'week':
      return isoWeekKey(date);
    case 'month':
      return date.slice(0, 7);
    case 'year':
      return date.slice(0, 4);
  }
}

/** Liste ordonnée des périodes couvertes par l'intervalle `from`–`to` (bornes incluses), sans trou. */
export function enumeratePeriods(from: string, to: string, granularity: Granularity): string[] {
  const keys: string[] = [];
  if (granularity === 'month' || granularity === 'year') {
    const step = granularity === 'month' ? 1 : 12;
    const last = periodKey(to, granularity);
    for (let cursor = addMonthsToMonthStart(from, 0); ; cursor = addMonthsToMonthStart(cursor, step)) {
      const key = periodKey(cursor, granularity);
      if (key > last) break;
      keys.push(key);
    }
    return keys;
  }
  const step = granularity === 'day' ? 1 : 7;
  // Semaine : on avance de 7 jours depuis `from`, puis on ajoute la semaine de `to` si elle manque.
  for (let cursor = from; cursor <= to; cursor = addDays(cursor, step)) keys.push(periodKey(cursor, granularity));
  const lastKey = periodKey(to, granularity);
  if (keys.at(-1) !== lastKey) keys.push(lastKey);
  return keys;
}

const HOUR_MS = 3_600_000;

/** Clé d'heure locale `AAAA-MM-JJTHH` (granularité « heure » des séries temporelles). */
export function localHourKey(instant: Date, timeZone: string): string {
  const parts = localParts(instant, timeZone);
  return `${parts.date}T${pad(parts.hour)}`;
}

/**
 * Heures locales couvertes par l'intervalle [`since`, `until`], dans l'ordre, sans doublon.
 * Au passage à l'heure d'hiver, l'heure répétée n'apparaît qu'une fois ; au passage à l'heure
 * d'été, l'heure qui n'existe pas n'apparaît pas.
 */
export function enumerateHours(since: Date, until: Date, timeZone: string): string[] {
  const keys: string[] = [];
  const start = Math.floor(since.getTime() / HOUR_MS) * HOUR_MS;
  for (let instant = start; instant <= until.getTime(); instant += HOUR_MS) {
    const key = localHourKey(new Date(instant), timeZone);
    if (keys.at(-1) !== key) keys.push(key);
  }
  return keys;
}

/** Décalage du fuseau à un instant donné, en millisecondes (heure locale − UTC). */
function offsetAt(instant: number, timeZone: string): number {
  const f = zonedFields(new Date(instant), timeZone);
  return Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute, f.second) - Math.floor(instant / 1000) * 1000;
}

/**
 * Instant UTC correspondant à `date` à `hour` heures dans le fuseau donné.
 * Pour une heure qui n'existe pas (passage à l'heure d'été), renvoie l'instant juste après le saut.
 */
export function zonedTimeToUtc(date: string, hour: number, timeZone: string): Date {
  const { year, month, day } = parseDate(date);
  const guess = Date.UTC(year, month - 1, day, hour);
  const first = guess - offsetAt(guess, timeZone);
  const second = guess - offsetAt(first, timeZone);
  return new Date(Math.max(first, second));
}

/** Prochaine occurrence de `hour` heures (heure locale) strictement après `after`. */
export function nextLocalTime(after: Date, hour: number, timeZone: string): Date {
  const today = localToday(after, timeZone);
  const candidate = zonedTimeToUtc(today, hour, timeZone);
  return candidate.getTime() > after.getTime() ? candidate : zonedTimeToUtc(addDays(today, 1), hour, timeZone);
}
