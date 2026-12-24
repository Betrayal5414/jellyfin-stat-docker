import { type LanguageCode, type LanguageDefinition, SOURCE_LANGUAGE, languageDefinition } from './languages';

/** Langue de la page, fixée une fois au démarrage (`main.ts`) ; changer de langue recharge la page. */
let active: LanguageDefinition = languageDefinition(SOURCE_LANGUAGE);

export function setActiveLanguage(code: LanguageCode): void {
  active = languageDefinition(code);
}

export function activeLanguage(): LanguageDefinition {
  return active;
}

/** Locale des nombres et des dates formatés en TypeScript (`toLocaleString`, `Intl`). */
export function activeLocale(): string {
  return active.locale;
}
