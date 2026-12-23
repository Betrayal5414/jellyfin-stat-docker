import { describe, expect, it } from 'vitest';
import { mapProviderIds } from '../../../src/integrations/jellyfin/jellyfin-client.js';
import type { EpisodeRow, MergeItemRow } from '../../../src/repositories/media-merge.repository.js';
import { matchEpisode, normalizeTitle, pickReplacement, uniqueByTitle } from '../../../src/services/catalog/media-merge.js';

const item = (values: Partial<MergeItemRow> & Pick<MergeItemRow, 'id'>): MergeItemRow => ({
  type: 'Series',
  name: "L'impératrice remariée",
  libraryId: 'lib',
  seriesId: null,
  seasonId: null,
  productionYear: 2026,
  imdbId: null,
  tmdbId: null,
  tvdbId: null,
  archived: false,
  placeholder: false,
  replacedBy: null,
  ...values,
});

describe('pickReplacement', () => {
  const source = item({ id: 'old', archived: true, tvdbId: '42' });

  it('retient l’unique fiche qui partage un identifiant, quels que soient son nom et sa bibliothèque', () => {
    const target = item({ id: 'new', name: 'The Remarried Empress', libraryId: 'autre', productionYear: null, tvdbId: '42', imdbId: 'tt1' });
    expect(pickReplacement(source, [target])?.id).toBe('new');
  });

  it('se replie sur le nom (sans accents ni majuscules), l’année et la bibliothèque', () => {
    const bare = item({ id: 'old', archived: true });
    expect(pickReplacement(bare, [item({ id: 'new', name: "L'IMPERATRICE REMARIEE" })])?.id).toBe('new');
    expect(pickReplacement(bare, [item({ id: 'new', productionYear: 2025 })])).toBeNull();
    expect(pickReplacement(bare, [item({ id: 'new', libraryId: 'autre' })])).toBeNull();
    expect(pickReplacement(item({ id: 'old', archived: true, productionYear: null }), [item({ id: 'new', productionYear: null })])).toBeNull();
  });

  it('écarte un identifiant contradictoire, une fiche archivée, minimale ou d’un autre type', () => {
    expect(pickReplacement(source, [item({ id: 'new', tvdbId: '43' })])).toBeNull();
    expect(pickReplacement(source, [item({ id: 'new', tvdbId: '42', archived: true })])).toBeNull();
    expect(pickReplacement(source, [item({ id: 'new', tvdbId: '42', placeholder: true })])).toBeNull();
    expect(pickReplacement(source, [item({ id: 'new', tvdbId: '42', type: 'Movie' })])).toBeNull();
  });

  it('ne choisit pas entre plusieurs fiches possibles', () => {
    expect(pickReplacement(source, [item({ id: 'a', tvdbId: '42' }), item({ id: 'b' })])).toBeNull();
  });
});

describe('fiches minimales de l’import Jellystat', () => {
  const episode = (id: string, name: string, season: number, number: number, premiere: string | null): EpisodeRow => ({
    id, name, seasonId: `s${season}`, libraryId: 'lib', season, episode: number, premiereDate: premiere === null ? null : new Date(premiere), firstPlayedAt: null,
  });
  const fallout = [
    episode('s1e4', 'Les Goules', 1, 4, '2024-04-10'),
    episode('s2e3', 'La Légion', 2, 3, '2025-12-31'),
    episode('s2e4', 'Le Démon dans la neige', 2, 4, '2026-01-07'),
    episode('s2e5', 'Le Cow-boy', 2, 5, '2026-01-14'),
  ];
  const played = (name: string, date: string | null) => ({ name, firstPlayedAt: date === null ? null : new Date(date) });

  it('compare les titres sans majuscules, caractères invisibles, apostrophes ni points de suspension finaux', () => {
    expect(normalizeTitle('‎Des Minions et des Monstres')).toBe(normalizeTitle('Des Minions et des monstres'));
    expect(normalizeTitle('Star Wars, épisode V : L’Empire contre-attaque')).toBe(normalizeTitle("Star Wars, épisode V : L'Empire contre-attaque"));
    expect(normalizeTitle('Un Arbre qui tombe dans la forêt…')).toBe(normalizeTitle('Un arbre qui tombe dans la forêt'));
    // Les accents comptent : deux titres différents le restent.
    expect(normalizeTitle('Été')).not.toBe(normalizeTitle('Ete'));
  });

  it('retrouve un épisode par son titre, seulement s’il est seul à le porter', () => {
    expect(matchEpisode(played('le démon dans la neige', '2026-01-09'), fallout)?.id).toBe('s2e4');
    expect(matchEpisode(played('La Légion', null), [...fallout, episode('autre', 'La légion', 3, 1, null)])).toBeNull();
    expect(matchEpisode(played('HEVC @ 1 151 kb/s', '2026-02-10'), fallout)).toBeNull();
  });

  it('« Épisode N » : le seul épisode N, sinon le plus récent diffusé avant la première lecture', () => {
    // Fallout, lu le 09/01/2026 : la saison 2 (diffusée le 07/01) plutôt que la saison 1 (2024).
    expect(matchEpisode(played('Épisode 4', '2026-01-09T11:22:40Z'), fallout)?.id).toBe('s2e4');
    // Lu en 2025 : seule la saison 1 était diffusée.
    expect(matchEpisode(played('Episode 4', '2025-06-01'), fallout)?.id).toBe('s1e4');
    // Un seul épisode 5 dans la série : retenu, même sans date.
    expect(matchEpisode(played('Épisode 5', null), fallout)?.id).toBe('s2e5');
    // Plusieurs saisons, date de lecture inconnue ou aucune diffusion connue avant : rien.
    expect(matchEpisode(played('Épisode 4', null), fallout)).toBeNull();
    expect(matchEpisode(played('Épisode 4', '2020-01-01'), fallout)).toBeNull();
    expect(matchEpisode(played('Épisode 9', '2026-01-09'), fallout)).toBeNull();
  });

  it('rattache à la seule fiche active du même titre, jamais quand il y en a plusieurs', () => {
    const series = [item({ id: 'sao-a', name: 'Sword Art Online' }), item({ id: 'sao-b', name: 'Sword Art Online' }), item({ id: 'fallout', name: 'Fallout' })];
    expect(uniqueByTitle('FALLOUT', series)?.id).toBe('fallout');
    expect(uniqueByTitle('Sword Art Online', series)).toBeNull();
    expect(uniqueByTitle('Fallout', [item({ id: 'old', name: 'Fallout', placeholder: true })])).toBeNull();
  });
});

describe('mapProviderIds', () => {
  it('lit IMDb, TMDB et TVDB sans tenir compte des majuscules, et ignore le reste', () => {
    expect(mapProviderIds({ Imdb: 'tt0001', TMDB: ' 42 ', tvdb: null, TvRage: '9' })).toEqual({ imdb: 'tt0001', tmdb: '42', tvdb: null });
    expect(mapProviderIds({ Tvdb: '', Imdb: 'a b', Tmdb: 'x'.repeat(33) })).toEqual({ imdb: null, tmdb: null, tvdb: null });
    expect(mapProviderIds(null)).toEqual({ imdb: null, tmdb: null, tvdb: null });
  });
});
