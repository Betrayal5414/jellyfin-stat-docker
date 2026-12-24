/**
 * Noms venus du serveur, affichés dans la langue de l'interface :
 * - noms de remplacement enregistrés en base (valeurs fixes, `backend/src/lib/placeholder-names.ts`) ;
 * - nom calculé d'une saison sans nom dans Jellyfin (code `placeholder`) ;
 * - « Total » et « Bibliothèque inconnue » des statistiques (reconnus à leur identifiant : clé `all`, bibliothèque `null`).
 * Appliqué à toutes les réponses de l'API par `serverNamesInterceptor`.
 */

const PLACEHOLDERS: Readonly<Record<string, () => string>> = {
  'Média inconnu': () => $localize`Média inconnu`,
  'Utilisateur inconnu': () => $localize`Utilisateur inconnu`,
  'Série inconnue': () => $localize`Série inconnue`,
};

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

function seasonName(season: Json): string | null {
  if (season['placeholder'] === 'season') return $localize`Saison ${season['indexNumber']}:season:`;
  if (season['placeholder'] === 'otherEpisodes') return $localize`Autres épisodes`;
  return null;
}

/** Part d'une bibliothèque (`LibraryShareDto`) sans bibliothèque connue. */
function isUnknownLibraryShare(value: Json): boolean {
  return value['libraryId'] === null && typeof value['name'] === 'string' && 'watchCount' in value && 'totalPlayMs' in value;
}

function localizeObject(value: Json): Json {
  const result: Json = {};
  for (const [key, entry] of Object.entries(value)) result[key] = localize(entry);
  const season = seasonName(value);
  if (season !== null) result['name'] = season;
  if (isUnknownLibraryShare(value)) result['name'] = $localize`Bibliothèque inconnue`;
  if (typeof value['groupBy'] === 'string' && Array.isArray(result['series'])) {
    result['series'] = (result['series'] as unknown[]).map((serie) => (isObject(serie) ? seriesLabel(value['groupBy'] as string, serie) : serie));
  }
  return result;
}

/** Série d'une évolution : « Total » (sans regroupement) ou bibliothèque inconnue. */
function seriesLabel(groupBy: string, serie: Json): Json {
  if (groupBy === 'none' && serie['key'] === 'all') return { ...serie, label: $localize`Total` };
  if (groupBy === 'library' && serie['key'] === null) return { ...serie, label: $localize`Bibliothèque inconnue` };
  return serie;
}

function localize(value: unknown): unknown {
  if (typeof value === 'string') return PLACEHOLDERS[value]?.() ?? value;
  if (Array.isArray(value)) return value.map(localize);
  if (isObject(value)) return localizeObject(value);
  return value;
}

/** Copie de `body` aux noms traduits ; les autres valeurs sont gardées telles quelles. */
export function localizeServerNames<T>(body: T): T {
  return localize(body) as T;
}
