import { activeLocale } from '../i18n/active-language';
import type { StatsGranularity, StatsPeriodDto } from '@contracts';
import type { PeriodRange } from '../../interfaces/period-range';
import type { ReportFilters } from '../../interfaces/report-filters';
import { apiUrl } from './api';

/** Paramètres d'adresse d'une période (les valeurs absentes ne sont pas envoyées). */
export function periodParams(range: PeriodRange): Record<string, string> {
  const params: Record<string, string> = {};
  if (range.from) params['from'] = range.from;
  if (range.to) params['to'] = range.to;
  if (range.since) params['since'] = range.since;
  return params;
}

const dayCount = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

/**
 * Granularité lisible pour un graphique d'activité : par heure sur 24 h, par jour jusqu'à deux mois,
 * par semaine jusqu'à six mois, par mois au-delà (et pour « Tout »).
 */
export function chartGranularity(range: PeriodRange): StatsGranularity {
  if (range.since) return 'hour';
  if (!range.from || !range.to) return 'month';
  const days = dayCount(range.from, range.to);
  if (days <= 62) return 'day';
  if (days <= 180) return 'week';
  return 'month';
}

/** Paramètres d'adresse des filtres de la page Rapports (période et filtres non vides). */
export function reportParams(filters: ReportFilters): Record<string, string> {
  const params = periodParams(filters.period);
  if (filters.libraryId) params['libraryId'] = filters.libraryId;
  if (filters.userId) params['userId'] = filters.userId;
  if (filters.mediaType) params['mediaType'] = filters.mediaType;
  return params;
}

/** Nombre maximal de périodes d'une série temporelle accepté par l'API. */
const MAX_PERIODS = 1000;

/**
 * Granularités utilisables pour une période (l'API refuse plus de 1 000 périodes) : l'heure jusqu'à
 * 2 jours, puis jour, semaine, mois, année. Pour « Tout », la période commence au premier visionnage
 * (`firstDate`, date locale) ; sans visionnage, jusqu'à aujourd'hui.
 */
export function availableGranularities(range: PeriodRange, firstDate: string | null, today: string): StatsGranularity[] {
  if (range.since) return ['hour', 'day'];
  const from = range.from ?? firstDate ?? today;
  const to = range.to ?? today;
  const days = Math.max(1, dayCount(from, to));
  const options: StatsGranularity[] = [];
  if (days <= 2) options.push('hour');
  if (days <= MAX_PERIODS) options.push('day');
  if (days / 7 <= MAX_PERIODS) options.push('week');
  options.push('month', 'year');
  return options;
}

/** Libellés du réglage « Barres ». */
export const BAR_LABELS: Record<StatsGranularity, string> = {
  hour: $localize`Heures`,
  day: $localize`Jours`,
  week: $localize`Semaines`,
  month: $localize`Mois`,
  year: $localize`Années`,
};

/** Bornes du réglage « Barres » de Rapports : découpage automatique et découpages proposés. */
const AUTO_MAX_BARS = 50;
const AUTO_MAX_WEEKS = 26;
const USEFUL_MIN_BARS = 3;
const USEFUL_MAX_BARS = 400;

/** Nombre de barres d'une période selon le découpage (dates locales AAAA-MM-JJ, bornes comprises). */
export function barCount(from: string, to: string, granularity: StatsGranularity): number {
  const days = Math.max(1, dayCount(from, to));
  const year = (date: string) => Number(date.slice(0, 4));
  const month = (date: string) => Number(date.slice(5, 7));
  switch (granularity) {
    case 'hour':
      return days * 24;
    case 'day':
      return days;
    case 'week':
      return Math.ceil(days / 7);
    case 'month':
      return (year(to) - year(from)) * 12 + month(to) - month(from) + 1;
    case 'year':
      return year(to) - year(from) + 1;
  }
}

/** Bornes datées d'une période (« Tout » commence au premier visionnage, ou aujourd'hui sans visionnage). */
const datedRange = (range: PeriodRange, firstDate: string | null, today: string) => ({ from: range.from ?? firstDate ?? today, to: range.to ?? today });

/**
 * Découpages proposés dans le réglage « Barres » : possibles pour l'API et utiles, c'est-à-dire donnant
 * entre 3 et 400 barres (pas de graphique d'une seule barre, ni de barres trop fines). « 24 h » : par heure.
 */
export function usefulGranularities(range: PeriodRange, firstDate: string | null, today: string): StatsGranularity[] {
  if (range.since) return ['hour'];
  const { from, to } = datedRange(range, firstDate, today);
  return availableGranularities(range, firstDate, today).filter((granularity) => {
    const bars = barCount(from, to, granularity);
    return bars >= USEFUL_MIN_BARS && bars <= USEFUL_MAX_BARS;
  });
}

/**
 * Découpage « Auto » : le plus fin qui donne 50 barres au plus, et des semaines seulement jusqu'à six
 * mois (26 barres) : « 12 mois » part du 1er du mois, onze mois plus tôt, et compterait 48 semaines
 * dans la première quinzaine du mois (24 h : par heure ; 30 jours : par jour ; 12 mois : par mois).
 */
export function autoGranularity(range: PeriodRange, firstDate: string | null, today: string): StatsGranularity {
  if (range.since) return 'hour';
  const { from, to } = datedRange(range, firstDate, today);
  const max = (granularity: StatsGranularity) => (granularity === 'week' ? AUTO_MAX_WEEKS : AUTO_MAX_BARS);
  return availableGranularities(range, firstDate, today).find((granularity) => barCount(from, to, granularity) <= max(granularity)) ?? 'year';
}

/** Mois abrégé de la langue de l'interface (« nov. » en français, « Nov » en anglais). */
const MONTH_LABEL = new Intl.DateTimeFormat(activeLocale(), { month: 'short' });
const monthLabel = (month: number) => MONTH_LABEL.format(new Date(2000, month - 1, 1));

/** Libellé court d'une période de série temporelle (« 13 h », « 23/11 », « S48 », « nov. 2026 », « 2026 »). */
export function periodLabel(key: string, granularity: StatsGranularity): string {
  switch (granularity) {
    case 'hour':
      return $localize`${Number(key.slice(11, 13))}:hour: h`;
    case 'day':
      return `${key.slice(8, 10)}/${key.slice(5, 7)}`;
    case 'week':
      return $localize`S${Number(key.slice(6))}:week:`;
    case 'month':
      return `${monthLabel(Number(key.slice(5, 7)))} ${key.slice(0, 4)}`;
    case 'year':
      return key;
  }
}

/** Libellé complet d'une période (tableau accessible, info-bulles). */
export function periodLongLabel(key: string, granularity: StatsGranularity): string {
  switch (granularity) {
    case 'hour':
      return $localize`${key.slice(8, 10)}:day:/${key.slice(5, 7)}:month: à ${Number(key.slice(11, 13))}:hour: h`;
    case 'day':
      return `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}`;
    case 'week':
      return $localize`semaine ${Number(key.slice(6))}:week: de ${key.slice(0, 4)}:year:`;
    default:
      return periodLabel(key, granularity);
  }
}

const DAY_LABEL = new Intl.DateTimeFormat(activeLocale(), { weekday: 'short', day: 'numeric', month: 'short' });

/** Libellé de la barre touchée sur téléphone : « mar. 24 nov. » pour un jour, sinon le libellé complet. */
export function periodTouchLabel(key: string, granularity: StatsGranularity): string {
  if (granularity !== 'day') return periodLongLabel(key, granularity);
  return DAY_LABEL.format(new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))));
}

/** Période couverte par une réponse de l'API : « Du 18/11/2026 au 17/12/2026 ». */
export function periodRangeLabel(period: StatsPeriodDto): string {
  if (period.since) return $localize`24 dernières heures`;
  const from = period.from ? periodLongLabel(period.from, 'day') : null;
  const to = period.to ? periodLongLabel(period.to, 'day') : null;
  if (from && to) return from === to ? $localize`Le ${from}:date:` : $localize`Du ${from}:from: au ${to}:to:`;
  if (from) return $localize`Depuis le ${from}:from:`;
  return to ? $localize`Jusqu’au ${to}:to:` : $localize`Toute la période`;
}

/** Adresse d'une image de média relayée par le backend (`tag` absent : cache d'une heure). */
export function itemImageUrl(itemId: string, tag: string | null | undefined, width = 240, type: 'Primary' | 'Backdrop' | 'Thumb' = 'Primary'): string {
  const params = new URLSearchParams({ width: String(width) });
  if (tag) params.set('tag', tag);
  return `${apiUrl(`images/items/${itemId}/${type}`)}?${params.toString()}`;
}

/** Adresse de la photo de profil d'un utilisateur. */
export function userImageUrl(userId: string, tag: string | null | undefined): string {
  return tag ? `${apiUrl(`images/users/${userId}`)}?tag=${encodeURIComponent(tag)}` : apiUrl(`images/users/${userId}`);
}
