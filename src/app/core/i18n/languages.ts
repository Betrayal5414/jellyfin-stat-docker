/**
 * Langues de l'interface. Ajouter une langue : une ligne ici, ses données de format (`startup-language.ts`), la
 * traduction des composants Optimus et son fichier `src/locale/messages.<code>.json`.
 */
export type LanguageCode = 'fr' | 'en';

export interface LanguageDefinition {
  code: LanguageCode;
  /** Nom de la langue dans cette langue (sélecteur de Paramètres → Apparence). */
  name: string;
  /** Locale des fonctions `Intl` et `toLocaleString`. */
  locale: string;
  /** Identifiant des données de format d'Angular (`LOCALE_ID`). */
  angularLocale: string;
}

export const LANGUAGES: readonly LanguageDefinition[] = [
  { code: 'fr', name: 'Français', locale: 'fr-FR', angularLocale: 'fr' },
  // Anglais au format britannique : jour/mois, heure sur 24 h, semaine commençant le lundi.
  { code: 'en', name: 'English', locale: 'en-GB', angularLocale: 'en-GB' },
];

/** Langue du code : ses textes ne demandent aucun fichier de traductions. */
export const SOURCE_LANGUAGE: LanguageCode = 'fr';
/** Langue d'un navigateur qui n'annonce aucune langue connue. */
export const FALLBACK_LANGUAGE: LanguageCode = 'en';
/** Langue choisie dans ce navigateur. */
export const LANGUAGE_STORAGE_KEY = 'jfs-language';

function knownLanguage(value: string | null | undefined): LanguageCode | null {
  return LANGUAGES.find((language) => language.code === value)?.code ?? null;
}

/** Langue mémorisée si elle est connue, sinon la première langue connue du navigateur, sinon l'anglais. */
export function pickLanguage(stored: string | null, browserLanguages: readonly string[]): LanguageCode {
  const remembered = knownLanguage(stored);
  if (remembered) return remembered;
  for (const tag of browserLanguages) {
    const language = knownLanguage(tag.split('-')[0]?.toLowerCase());
    if (language) return language;
  }
  return FALLBACK_LANGUAGE;
}

export function languageDefinition(code: LanguageCode): LanguageDefinition {
  return LANGUAGES.find((language) => language.code === code) ?? LANGUAGES[0];
}
