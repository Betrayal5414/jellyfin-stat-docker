import type { SessionBreakdownEntryDto } from '@contracts';
import type { ShareEntry } from '../../../interfaces/share-entry';
import type { ShareMeasure } from '../../../interfaces/share-measure';
import type { ShareSource } from '../../../interfaces/share-source';
import type { ShareUnit } from '../../../interfaces/share-unit';
import { countLabel } from '../../../core/i18n/plural';
import { formatDuration } from '../../pipes/format';

/** Entrées colorées au plus : au-delà, les 5 premières et « Autres » (dans la 6ᵉ couleur de la palette). */
export const SHARE_COLOR_COUNT = 6;

/** Films, puis séries, puis autres médias : toujours dans cet ordre, comme dans les graphiques. */
export const MEDIA_TYPE_ORDER: Readonly<Record<string, number>> = { Movie: 0, Episode: 1, Other: 2 };
export const mediaTypeRank = (mediaType: string) => MEDIA_TYPE_ORDER[mediaType] ?? 3;

/** Mot de chaque unité, au singulier et au pluriel. */
const UNIT_FORMS: Record<ShareUnit, { one: string; other: string }> = {
  visionnage: { one: $localize`visionnage`, other: $localize`visionnages` },
  lecture: { one: $localize`lecture`, other: $localize`lectures` },
};

/** Détail d'une entrée : « 12 visionnages · 3 h 05 ». */
export function shareDetail(count: number, totalPlayMs: number, unit: ShareUnit): string {
  return `${countLabel(count, UNIT_FORMS[unit])} · ${formatDuration(totalPlayMs)}`;
}

/** Base des pourcentages, écrite à côté du titre du groupe. */
export function shareCaption(measure: ShareMeasure, unit: ShareUnit): string {
  if (measure === 'time') return $localize`% du temps de visionnage`;
  return unit === 'lecture' ? $localize`% des lectures` : $localize`% des visionnages`;
}

/** Répartition des sessions (applications, méthodes de lecture) en chiffres bruts ; `null` = « Inconnue ». */
export function sessionSources(items: readonly SessionBreakdownEntryDto[] | undefined, label: (key: string) => string = (key) => key): ShareSource[] {
  return (items ?? []).map((item) => ({
    label: item.key === null ? $localize`Inconnue` : label(item.key),
    count: item.sessionCount,
    totalPlayMs: item.totalPlayMs,
    ...(item.key === null ? { unknown: true } : {}),
  }));
}

/**
 * Entrées affichables d'une répartition, selon la mesure choisie :
 * - triées de la plus grande à la plus petite, les valeurs inconnues en dernier (sauf `sort: false`,
 *   pour un ordre naturel comme les jours de la semaine) ;
 * - avec `fold`, au-delà de six entrées (une couleur chacune, jamais réutilisée), les cinq premières
 *   sont gardées et les suivantes, inconnues comprises, regroupées sous « Autres », dans la couleur
 *   suivante de la palette.
 */
export function shareEntries(
  sources: readonly ShareSource[],
  measure: ShareMeasure,
  unit: ShareUnit,
  { fold = false, sort = true }: { fold?: boolean; sort?: boolean } = {},
): ShareEntry[] {
  const valueOf = (source: ShareSource) => (measure === 'time' ? source.totalPlayMs : source.count);
  const sorted = sort ? [...sources].sort((a, b) => Number(a.unknown ?? false) - Number(b.unknown ?? false) || valueOf(b) - valueOf(a)) : [...sources];
  let kept = sorted;
  if (fold && sorted.length > SHARE_COLOR_COUNT) {
    const rest = sorted.slice(SHARE_COLOR_COUNT - 1);
    kept = [
      ...sorted.slice(0, SHARE_COLOR_COUNT - 1),
      {
        label: $localize`Autres (${rest.length}:count:)`,
        count: rest.reduce((sum, source) => sum + source.count, 0),
        totalPlayMs: rest.reduce((sum, source) => sum + source.totalPlayMs, 0),
      },
    ];
  }
  return kept.map((source) => ({
    label: source.label,
    value: valueOf(source),
    detail: shareDetail(source.count, source.totalPlayMs, unit),
    ...(source.unknown ? { unknown: true } : {}),
    ...(source.color ? { color: source.color } : {}),
  }));
}
