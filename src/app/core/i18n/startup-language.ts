import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { loadTranslations } from '@angular/localize';
import { setActiveLanguage } from './active-language';
import { type LanguageCode, LANGUAGE_STORAGE_KEY, SOURCE_LANGUAGE, pickLanguage } from './languages';

/** Chargement d'une langue autre que le français : ses traductions et ses données de format. */
export interface LanguageLoaders {
  translations(code: LanguageCode): Promise<Record<string, string>>;
  localeData(code: LanguageCode): Promise<unknown>;
}

function readStored(storage: Pick<Storage, 'getItem'> | null): string | null {
  try {
    return storage?.getItem(LANGUAGE_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

/**
 * Choisit la langue de la page et la prépare, avant le chargement de l'application : `$localize` traduit un
 * texte la première fois qu'il est évalué. Un échec de chargement démarre l'application en français.
 */
export async function prepareLanguage(
  doc: Document,
  storage: Pick<Storage, 'getItem'> | null,
  browserLanguages: readonly string[],
  loaders: LanguageLoaders,
): Promise<LanguageCode> {
  registerLocaleData(localeFr);
  const wanted = pickLanguage(readStored(storage), browserLanguages);
  let code: LanguageCode = SOURCE_LANGUAGE;
  if (wanted !== SOURCE_LANGUAGE) {
    try {
      const [translations, data] = await Promise.all([loaders.translations(wanted), loaders.localeData(wanted)]);
      if (data) registerLocaleData(data);
      loadTranslations(translations);
      code = wanted;
    } catch (error) {
      console.error(`Langue « ${wanted} » indisponible, affichage en français.`, error);
    }
  }
  setActiveLanguage(code);
  doc.documentElement.lang = code;
  return code;
}
