import { clearTranslations } from '@angular/localize';
import { activeLocale, setActiveLanguage } from './active-language';
import { type LanguageLoaders, prepareLanguage } from './startup-language';

function loaders(overrides: Partial<LanguageLoaders> = {}) {
  return {
    translations: vi.fn(async () => ({ greeting: 'Hello' })),
    localeData: vi.fn(async () => undefined),
    ...overrides,
  } satisfies LanguageLoaders;
}

const storage = (value: string | null) => ({ getItem: () => value });

describe('prepareLanguage', () => {
  afterEach(() => {
    setActiveLanguage('fr');
    clearTranslations();
    document.documentElement.lang = 'fr';
  });

  it('charge l’anglais mémorisé et règle la langue de la page', async () => {
    const load = loaders();
    expect(await prepareLanguage(document, storage('en'), ['fr-FR'], load)).toBe('en');
    expect(load.translations).toHaveBeenCalledWith('en');
    expect(load.localeData).toHaveBeenCalledWith('en');
    expect($localize`:@@greeting:Bonjour`).toBe('Hello');
    expect(document.documentElement.lang).toBe('en');
    expect(activeLocale()).toBe('en-GB');
  });

  it('ne charge rien pour le français', async () => {
    const load = loaders();
    expect(await prepareLanguage(document, storage(null), ['fr-FR'], load)).toBe('fr');
    expect(load.translations).not.toHaveBeenCalled();
    expect(load.localeData).not.toHaveBeenCalled();
    expect(document.documentElement.lang).toBe('fr');
  });

  it('démarre en français si les traductions ne se chargent pas', async () => {
    const load = loaders({ translations: vi.fn(async () => Promise.reject(new Error('chunk introuvable'))) });
    expect(await prepareLanguage(document, storage('en'), [], load)).toBe('fr');
    expect(document.documentElement.lang).toBe('fr');
    expect(activeLocale()).toBe('fr-FR');
    expect($localize`:@@greeting:Bonjour`).toBe('Bonjour');
  });

  it('prend la langue du navigateur quand le stockage est indisponible', async () => {
    expect(await prepareLanguage(document, null, ['en-US'], loaders())).toBe('en');
  });
});
