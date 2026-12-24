import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, LOCALE_ID, provideBrowserGlobalErrorListeners } from '@angular/core';
import { PreloadAllModules, provideRouter, withComponentInputBinding, withInMemoryScrolling, withPreloading } from '@angular/router';
import { ConfirmationService, MessageService } from '@openng/optimus-ui/api';
import { provideOptimus } from '@openng/optimus-ui/config';
import { routes } from './app.routes';
import { csrfInterceptor } from './core/api/csrf.interceptor';
import { errorInterceptor } from './core/api/error.interceptor';
import { serverNamesInterceptor } from './core/api/server-names.interceptor';
import type { Translation } from '@openng/optimus-ui/api';
import type { LanguageCode, LanguageDefinition } from './core/i18n/languages';
import { OPTIMUS_EN } from './core/i18n/optimus-en';
import { OPTIMUS_FR } from './core/i18n/optimus-fr';
import { createAppPreset } from './core/theme/preset';
import { readStartupScales } from './core/theme/theme-scales';

/** Textes des composants Optimus dans chaque langue. */
const OPTIMUS_TRANSLATIONS: Record<LanguageCode, Translation> = { fr: OPTIMUS_FR, en: OPTIMUS_EN };

/** Thème mémorisé dans ce navigateur : le preset démarre directement avec ses gammes (pas de flash). */
const scales = readStartupScales();

/** Configuration de l'application dans la langue choisie au démarrage (`main.ts`). */
export const createAppConfig = (language: LanguageDefinition): ApplicationConfig => ({
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: LOCALE_ID, useValue: language.angularLocale },
    // Pages téléchargées en arrière-plan après le démarrage : pas d'attente au premier clic dans le menu.
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' }), withPreloading(PreloadAllModules)),
    provideHttpClient(withFetch(), withInterceptors([csrfInterceptor, errorInterceptor, serverNamesInterceptor])),
    provideOptimus({
      theme: {
        preset: createAppPreset(scales),
        options: {
          darkModeSelector: '.app-dark',
          cssLayer: { name: 'optimus', order: 'theme, base, optimus' },
        },
      },
      ripple: true,
      translation: OPTIMUS_TRANSLATIONS[language.code],
    }),
    MessageService,
    ConfirmationService,
  ],
});
