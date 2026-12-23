import type { Logger } from '../../lib/logger.js';
import type {
  EpisodeRow,
  MediaMergeRepository,
  MergeDestination,
  MergeItemRow,
  MergeResult,
  MergeableType,
  SeasonRow,
} from '../../repositories/media-merge.repository.js';

/**
 * Rattachement des lectures d'une ancienne fiche à la fiche active qui la remplace.
 * - Automatique, après chaque synchronisation du catalogue :
 *   - série ou film archivé (supprimé de Jellyfin puis recréé) qui a des lectures : fusionné avec
 *     l'unique fiche active du même type qui partage un identifiant de métadonnées (IMDb, TMDB,
 *     TVDB) ou, à défaut, le même nom, la même année et la même bibliothèque. Un identifiant
 *     contradictoire (même base, valeur différente) écarte la fiche ; plusieurs fiches possibles :
 *     rien n'est fait (fusion à la main) ;
 *   - fiche minimale de l'import Jellystat (ancien identifiant, sans métadonnées) : film rattaché à
 *     l'unique film actif du même nom (`sameTitle`) ; épisode rattaché si sa série porte le nom
 *     d'une seule série active et si `matchEpisode` y désigne un seul épisode.
 * - À la main (`POST /items/:id/merge`) : l'administrateur choisit la fiche active (série, film ou
 *   épisode ; source archivée ou minimale).
 */

const PROVIDER_KEYS = ['imdbId', 'tmdbId', 'tvdbId'] as const;

const sameText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

/**
 * Titre comparable : sans caractères invisibles (marques de direction, espaces de largeur nulle),
 * apostrophes et guillemets unifiés, points de suspension finaux et espaces en trop retirés, en
 * minuscules. Les accents restent (« Épisode » et « Episode » sont traités par `matchEpisode`).
 */
export function normalizeTitle(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[​-‏‪-‮⁠-⁤﻿]/g, '')
    .replace(/[’‘ʼ´`]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/\s*(?:…|\.\.\.)\s*$/u, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('fr');
}

const sameTitle = (a: string, b: string) => normalizeTitle(a) === normalizeTitle(b);

/** Nom générique donné par Jellyfin à un épisode sans métadonnées (« Épisode 4 »). */
const GENERIC_EPISODE = /^(?:épisode|episode|ep\.?) ?(\d+)$/u;

/**
 * Épisode actif qui correspond à un ancien épisode (fiche minimale ou archivée) :
 * 1. le seul épisode du même titre (`normalizeTitle`) ;
 * 2. pour un nom générique « Épisode N » : le seul épisode numéro N de la série, ou, s'il y en a un
 *    par saison, le plus récent diffusé avant la première lecture (Jellyfin nomme ainsi un épisode
 *    tout juste ajouté, avant ses métadonnées).
 * `null` si aucun ou si le choix reste ambigu.
 */
export function matchEpisode(old: Pick<EpisodeRow, 'name' | 'firstPlayedAt'>, candidates: readonly EpisodeRow[]): EpisodeRow | null {
  const title = normalizeTitle(old.name);
  const byTitle = candidates.filter((candidate) => normalizeTitle(candidate.name) === title);
  if (byTitle.length > 0) return byTitle.length === 1 ? (byTitle[0] ?? null) : null;
  const generic = GENERIC_EPISODE.exec(title);
  if (!generic) return null;
  const number = Number(generic[1]);
  const sameNumber = candidates.filter((candidate) => candidate.episode === number);
  if (sameNumber.length <= 1) return sameNumber[0] ?? null;
  const playedAt = old.firstPlayedAt;
  if (playedAt === null) return null;
  const aired = sameNumber
    .filter((candidate) => candidate.premiereDate !== null && candidate.premiereDate.getTime() <= playedAt.getTime())
    .sort((a, b) => b.premiereDate!.getTime() - a.premiereDate!.getTime());
  const [latest, previous] = aired;
  if (!latest) return null;
  return previous && previous.premiereDate!.getTime() === latest.premiereDate!.getTime() ? null : latest;
}

/** Fiche qui remplace `source` parmi les candidates, `null` si aucune ou plusieurs. */
export function pickReplacement(source: MergeItemRow, candidates: readonly MergeItemRow[]): MergeItemRow | null {
  const matches = candidates.filter((candidate) => {
    if (candidate.id === source.id || candidate.type !== source.type || candidate.archived || candidate.placeholder) return false;
    const conflict = PROVIDER_KEYS.some((key) => source[key] !== null && candidate[key] !== null && source[key] !== candidate[key]);
    if (conflict) return false;
    const sharedId = PROVIDER_KEYS.some((key) => source[key] !== null && source[key] === candidate[key]);
    const sameName =
      source.libraryId !== null &&
      source.libraryId === candidate.libraryId &&
      source.productionYear !== null &&
      source.productionYear === candidate.productionYear &&
      sameText(source.name, candidate.name);
    return sharedId || sameName;
  });
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

/** Seule fiche active portant le titre de `name` (`normalizeTitle`), `null` si aucune ou plusieurs. */
export function uniqueByTitle(name: string, candidates: readonly MergeItemRow[]): MergeItemRow | null {
  const matches = candidates.filter((candidate) => !candidate.archived && !candidate.placeholder && sameTitle(candidate.name, name));
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

export type MergeErrorCode = 'SOURCE_NOT_FOUND' | 'TARGET_NOT_FOUND' | 'NOT_MERGEABLE';

export class MergeError extends Error {
  constructor(
    readonly code: MergeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'MergeError';
  }
}

const isMergeable = (type: string): type is MergeableType => type === 'Series' || type === 'Movie' || type === 'Episode';

/** Index par clé « saison:épisode », en écartant les numéros présents plusieurs fois (ambigus). */
function uniqueByNumber<T extends { season: number | null }>(rows: readonly T[], episode: (row: T) => number | null): Map<string, T> {
  const index = new Map<string, T>();
  const duplicates = new Set<string>();
  for (const row of rows) {
    const number = episode(row);
    if (row.season === null || number === null) continue;
    const key = `${row.season}:${number}`;
    if (index.has(key)) duplicates.add(key);
    else index.set(key, row);
  }
  for (const key of duplicates) index.delete(key);
  return index;
}

const toDestination = (episode: EpisodeRow, seriesId: string, fallbackLibrary: string | null): MergeDestination => ({
  id: episode.id,
  seriesId,
  seasonId: episode.seasonId,
  libraryId: episode.libraryId ?? fallbackLibrary,
});

export class MediaMergeService {
  constructor(
    private readonly repository: MediaMergeRepository,
    private readonly logger: Logger,
  ) {}

  /** Fusionne les fiches archivées et minimales reconnues. Renvoie le nombre de fusions faites. */
  async autoMerge(): Promise<number> {
    let merged = 0;
    for (const source of await this.repository.findOrphans()) {
      const target = pickReplacement(source, await this.repository.findReplacementCandidates(source));
      if (!target || !isMergeable(source.type)) continue;
      const result = await this.mergeItems(source, target);
      this.logger.info({ sourceId: source.id, targetId: target.id, name: source.name, ...result }, 'média recréé par Jellyfin : lectures rattachées');
      merged += 1;
    }
    return merged + (await this.attachPlaceholders());
  }

  /** Fiches minimales de l'import Jellystat reconnues sans ambiguïté (voir l'en-tête). */
  private async attachPlaceholders(): Promise<number> {
    let attached = 0;
    const movies = await this.repository.findPlaceholderMovies();
    if (movies.length > 0) {
      const activeMovies = await this.repository.findActive('Movie');
      for (const source of movies) {
        const target = uniqueByTitle(source.name, activeMovies);
        if (!target) continue;
        const result = await this.mergeItems(source, target);
        this.logger.info({ sourceId: source.id, targetId: target.id, name: source.name, ...result }, 'film de l’import Jellystat rattaché à sa fiche actuelle');
        attached += 1;
      }
    }

    const episodes = await this.repository.findPlaceholderEpisodes();
    if (episodes.length === 0) return attached;
    const activeSeries = await this.repository.findActive('Series');
    const episodesBySeries = new Map<string, EpisodeRow[]>();
    for (const source of episodes) {
      const series = source.seriesName === null ? null : uniqueByTitle(source.seriesName, activeSeries);
      if (!series) continue;
      let candidates = episodesBySeries.get(series.id);
      if (!candidates) {
        candidates = await this.repository.episodesOf(series.id, true);
        episodesBySeries.set(series.id, candidates);
      }
      const target = matchEpisode(source, candidates);
      if (!target) continue;
      const parents = new Map<string, string>();
      if (source.seriesId) parents.set(source.seriesId, series.id);
      if (source.seasonId && target.seasonId) parents.set(source.seasonId, target.seasonId);
      const result = await this.repository.apply({
        sourceId: source.id,
        targetId: target.id,
        destinations: new Map([[source.id, toDestination(target, series.id, series.libraryId)]]),
        parents,
      });
      this.logger.info({ sourceId: source.id, targetId: target.id, name: `${source.seriesName} - ${source.name}`, ...result }, 'épisode de l’import Jellystat rattaché à sa fiche actuelle');
      attached += 1;
    }
    return attached;
  }

  /**
   * Fusion demandée par l'administrateur : `sourceId` doit être une série, un film ou un épisode
   * archivé ou minimal, `targetId` une fiche active du même type.
   */
  async merge(sourceId: string, targetId: string): Promise<MergeResult> {
    const [source, target] = await Promise.all([this.repository.findItem(sourceId), this.repository.findItem(targetId)]);
    if (!source) throw new MergeError('SOURCE_NOT_FOUND', 'Média introuvable.');
    if (!target) throw new MergeError('TARGET_NOT_FOUND', 'Média de destination introuvable.');
    if (!isMergeable(source.type)) throw new MergeError('NOT_MERGEABLE', 'Seuls une série, un film ou un épisode peuvent être fusionnés.');
    if (!source.archived && !source.placeholder) {
      throw new MergeError('NOT_MERGEABLE', 'Ce média est encore présent dans Jellyfin : seule une fiche supprimée ou importée peut être fusionnée.');
    }
    if (target.id === source.id || target.type !== source.type) throw new MergeError('NOT_MERGEABLE', 'La destination doit être un autre média du même type.');
    if (target.archived || target.placeholder) throw new MergeError('NOT_MERGEABLE', 'La destination doit être un média présent dans Jellyfin.');
    const result = await this.mergeItems(source, target);
    this.logger.info({ sourceId, targetId, name: source.name, ...result }, 'fusion de médias demandée par l’administrateur');
    return result;
  }

  /** Construit et applique le plan de fusion de `source` vers `target` (même type). */
  private async mergeItems(source: MergeItemRow, target: MergeItemRow): Promise<MergeResult> {
    if (source.type === 'Movie') {
      return this.repository.apply({
        sourceId: source.id,
        targetId: target.id,
        destinations: new Map([[source.id, { id: target.id, seriesId: null, seasonId: null, libraryId: target.libraryId }]]),
      });
    }
    if (source.type === 'Episode') {
      const parents = new Map<string, string>();
      if (source.seriesId && target.seriesId) parents.set(source.seriesId, target.seriesId);
      if (source.seasonId && target.seasonId) parents.set(source.seasonId, target.seasonId);
      return this.repository.apply({
        sourceId: source.id,
        targetId: target.id,
        destinations: new Map([[source.id, { id: target.id, seriesId: target.seriesId, seasonId: target.seasonId, libraryId: target.libraryId }]]),
        parents,
      });
    }
    // Série : chaque épisode par son numéro de saison et d'épisode, sinon par son titre (`matchEpisode`).
    const [oldEpisodes, newEpisodes, oldSeasons, newSeasons] = await Promise.all([
      this.repository.episodesOf(source.id, false),
      this.repository.episodesOf(target.id, true),
      this.repository.seasonsOf(source.id, false),
      this.repository.seasonsOf(target.id, true),
    ]);
    const byNumber = uniqueByNumber(newEpisodes, (row) => row.episode);
    const destinations = new Map<string, MergeDestination>();
    for (const old of oldEpisodes) {
      const numbered = old.season === null || old.episode === null ? undefined : byNumber.get(`${old.season}:${old.episode}`);
      const match = numbered ?? matchEpisode(old, newEpisodes);
      if (match) destinations.set(old.id, toDestination(match, target.id, target.libraryId));
    }
    const seasonByNumber = uniqueByNumber<SeasonRow>(newSeasons, () => 0);
    const replacedItems = new Map<string, string>();
    for (const old of oldSeasons) {
      const match = old.season === null ? undefined : seasonByNumber.get(`${old.season}:0`);
      if (match) replacedItems.set(old.id, match.id);
    }
    return this.repository.apply({ sourceId: source.id, targetId: target.id, destinations, replacedItems });
  }
}
