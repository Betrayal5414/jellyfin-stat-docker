import { DOCUMENT } from '@angular/common';
import { InjectionToken, Service, inject } from '@angular/core';
import { activeLanguage } from './active-language';
import { LANGUAGES, LANGUAGE_STORAGE_KEY, type LanguageCode } from './languages';

/** Rechargement de la page (remplacé dans les tests). */
export const PAGE_RELOAD = new InjectionToken<() => void>('PAGE_RELOAD', {
  factory: () => {
    const document = inject(DOCUMENT);
    return () => document.defaultView?.location.reload();
  },
});

/** Langue de l'interface : choisie au démarrage, changée en rechargeant la page (traductions chargées avant l'application). */
@Service()
export class LanguageService {
  private readonly reload = inject(PAGE_RELOAD);

  readonly current: LanguageCode = activeLanguage().code;
  readonly options: readonly { value: LanguageCode; label: string }[] = LANGUAGES.map((language) => ({ value: language.code, label: language.name }));

  change(code: LanguageCode): void {
    if (code === this.current) return;
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, code);
    } catch {
      // Stockage refusé : la langue ne peut pas être retenue, la page reste dans la langue en cours.
      return;
    }
    this.reload();
  }
}
