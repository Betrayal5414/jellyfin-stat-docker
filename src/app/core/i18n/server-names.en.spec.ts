import { loadEnglish, restoreFrench } from '../../../testing/i18n';

describe('noms venus du serveur, en anglais', () => {
  beforeAll(() => loadEnglish());
  afterAll(() => restoreFrench());

  it('traduit les noms de remplacement et les noms calculés', async () => {
    const { localizeServerNames } = await import('./server-names');
    const body = localizeServerNames({
      user: { name: 'Utilisateur inconnu' },
      seasons: [{ name: 'Season 2', placeholder: 'season', indexNumber: 2 }],
      byLibrary: [{ libraryId: null, name: 'Unknown library', watchCount: 1, totalPlayMs: 2 }],
    });
    expect(body).toEqual({
      user: { name: 'Unknown user' },
      seasons: [{ name: 'Season 2', placeholder: 'season', indexNumber: 2 }],
      byLibrary: [{ libraryId: null, name: 'Unknown library', watchCount: 1, totalPlayMs: 2 }],
    });
  });
});
