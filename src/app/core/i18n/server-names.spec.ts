import { localizeServerNames } from './server-names';

describe('noms venus du serveur', () => {
  it('affiche les noms de remplacement enregistrés dans la langue de l’interface', () => {
    const body = { items: [{ user: { id: 'u', name: 'Utilisateur inconnu' }, item: { name: 'Média inconnu', seriesName: 'Série inconnue' } }] };
    expect(localizeServerNames(body)).toEqual(body);
  });

  it('nomme une saison calculée d’après son code', () => {
    const seasons = [
      { id: null, name: 'Season 2', placeholder: 'season', indexNumber: 2, episodes: [] },
      { id: null, name: 'Other episodes', placeholder: 'otherEpisodes', indexNumber: null, episodes: [] },
      { id: 's', name: 'Spéciaux', indexNumber: 0, episodes: [] },
    ];
    expect(localizeServerNames({ seasons }).seasons.map((season: { name: string }) => season.name)).toEqual(['Saison 2', 'Autres épisodes', 'Spéciaux']);
  });

  it('nomme le total et la bibliothèque inconnue des statistiques', () => {
    const total = { groupBy: 'none', series: [{ key: 'all', label: 'Total', values: [] }] };
    expect(localizeServerNames(total).series[0]!.label).toBe('Total');
    const libraries = { groupBy: 'library', series: [{ key: 'l1', label: 'Films', values: [] }, { key: null, label: 'Unknown library', values: [] }] };
    expect(localizeServerNames(libraries).series.map((serie: { label: string }) => serie.label)).toEqual(['Films', 'Bibliothèque inconnue']);
    const shares = { byLibrary: [{ libraryId: null, name: 'Unknown library', watchCount: 1, totalPlayMs: 2 }] };
    expect(localizeServerNames(shares).byLibrary[0]!.name).toBe('Bibliothèque inconnue');
  });

  it('laisse les autres valeurs intactes', () => {
    const body = { item: { libraryId: null, name: 'Film sans bibliothèque' }, count: 3, empty: null };
    expect(localizeServerNames(body)).toEqual(body);
  });
});
