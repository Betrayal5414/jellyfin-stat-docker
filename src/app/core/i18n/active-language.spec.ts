import { activeLanguage, activeLocale, setActiveLanguage } from './active-language';

describe('langue active', () => {
  afterEach(() => setActiveLanguage('fr'));

  it('vaut le français par défaut', () => {
    expect(activeLanguage().code).toBe('fr');
    expect(activeLocale()).toBe('fr-FR');
  });

  it('suit la langue choisie au démarrage', () => {
    setActiveLanguage('en');
    expect(activeLanguage().code).toBe('en');
    expect(activeLocale()).toBe('en-GB');
  });
});
