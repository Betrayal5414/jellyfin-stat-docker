import { FALLBACK_LANGUAGE, LANGUAGES, SOURCE_LANGUAGE, languageDefinition, pickLanguage } from './languages';

describe('languages', () => {
  it('liste le français puis l’anglais, chacun nommé dans sa langue', () => {
    expect(LANGUAGES.map((language) => [language.code, language.name, language.locale, language.angularLocale])).toEqual([
      ['fr', 'Français', 'fr-FR', 'fr'],
      ['en', 'English', 'en-GB', 'en-GB'],
    ]);
    expect(SOURCE_LANGUAGE).toBe('fr');
    expect(FALLBACK_LANGUAGE).toBe('en');
    expect(languageDefinition('en').name).toBe('English');
  });

  describe('pickLanguage', () => {
    it('garde la langue mémorisée si elle est connue', () => {
      expect(pickLanguage('en', ['fr-FR'])).toBe('en');
    });

    it('prend la première langue connue du navigateur, sur la langue seule', () => {
      expect(pickLanguage(null, ['en-US', 'fr'])).toBe('en');
      expect(pickLanguage(null, ['de-DE', 'fr-FR'])).toBe('fr');
    });

    it('se replie sur l’anglais pour un navigateur dans une autre langue', () => {
      expect(pickLanguage(null, ['de-DE'])).toBe('en');
      expect(pickLanguage('', [])).toBe('en');
    });

    it('ignore une langue mémorisée inconnue', () => {
      expect(pickLanguage('de', ['fr-FR'])).toBe('fr');
    });
  });
});
