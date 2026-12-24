import type { LanguageLoaders } from './startup-language';

/** Fichier produit par `ng extract-i18n --format json` puis traduit. */
interface TranslationFile {
  locale: string;
  translations: Record<string, string>;
}

/** Fichiers de traductions et données de format, chargés à la demande (un morceau séparé par langue). */
export const LANGUAGE_LOADERS: LanguageLoaders = {
  async translations(code) {
    switch (code) {
      case 'en':
        return ((await import('../../../locale/messages.en.json')).default as TranslationFile).translations;
      default:
        return {};
    }
  },
  async localeData(code) {
    switch (code) {
      case 'en':
        return (await import('@angular/common/locales/en-GB')).default;
      default:
        return undefined;
    }
  },
};
