/**
 * Adresse de la fiche d'un média : un film a sa fiche, une série aussi, un épisode aussi
 * (`/series/:idSérie/episodes/:id`) ; une saison mène à sa série. Avec `episodeToSeries`, un épisode
 * mène lui aussi à sa série (« Récemment ajoutés » du tableau de bord). `null` si le média n'a pas de
 * fiche (type inconnu, série absente).
 */
export function mediaRoute(media: { id: string; type: string; seriesId: string | null }, options: { episodeToSeries?: boolean } = {}): string[] | null {
  switch (media.type) {
    case 'Movie':
      return ['/films', media.id];
    case 'Series':
      return ['/series', media.id];
    case 'Episode':
      if (!media.seriesId) return null;
      return options.episodeToSeries ? ['/series', media.seriesId] : ['/series', media.seriesId, 'episodes', media.id];
    case 'Season':
      return media.seriesId ? ['/series', media.seriesId] : null;
    default:
      return null;
  }
}
