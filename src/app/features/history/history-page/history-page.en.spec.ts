import { loadEnglish, restoreFrench } from '../../../../testing/i18n';

describe('historique en anglais : bouton des lectures d’un visionnage', () => {
  beforeAll(() => loadEnglish());
  afterAll(() => restoreFrench());

  it('nomme le bouton en anglais, plié comme déplié', async () => {
    const { sessionsToggleLabel } = await import('./history-page');
    expect(sessionsToggleLabel(false, 2, 'Winter')).toBe('Show the 2 plays of Winter');
    expect(sessionsToggleLabel(true, 2, 'Winter')).toBe('Hide the 2 plays of Winter');
  }, 20000);
});
