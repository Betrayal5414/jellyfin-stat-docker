import { expectNoFrenchText, loadEnglish, restoreFrench } from '../../../testing/i18n';

describe('messages d’erreur du serveur en anglais', () => {
  beforeAll(() => loadEnglish());
  afterAll(() => restoreFrench());

  it('traduit chaque clé, valeurs insérées comprises', async () => {
    const { API_MESSAGES } = await import('./api-messages');
    const params = { minutes: 1, megabytes: 50, reason: 'EOF', migrations: '9999-x', periods: 2000, max: 1000, min: 5 };
    const texts = Object.values(API_MESSAGES).map((translate) => translate(params));
    expectNoFrenchText(texts);
    expect(API_MESSAGES['auth.tooManyAttempts']({ minutes: 1 })).toBe('Too many attempts. Try again in 1 minute.');
    expect(API_MESSAGES['backups.tooLarge']({ megabytes: 50 })).toBe('The file exceeds 50 MB.');
  });
});
