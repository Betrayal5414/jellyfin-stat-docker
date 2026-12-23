import { registerLocaleData } from '@angular/common';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import localeFr from '@angular/common/locales/fr';
import { ApplicationConfig, LOCALE_ID, provideBrowserGlobalErrorListeners } from '@angular/core';
import { PreloadAllModules, provideRouter, withComponentInputBinding, withInMemoryScrolling, withPreloading } from '@angular/router';
import { ConfirmationService, MessageService } from '@openng/optimus-ui/api';
import { provideOptimus } from '@openng/optimus-ui/config';
import { routes } from './app.routes';
import { csrfInterceptor } from './core/api/csrf.interceptor';
import { errorInterceptor } from './core/api/error.interceptor';
import { OPTIMUS_FR } from './core/i18n/optimus-fr';
import { createAppPreset } from './core/theme/preset';
import { readStartupScales } from './core/theme/theme-scales';

registerLocaleData(localeFr);

/** Thème mémorisé dans ce navigateur : le preset démarre directement avec ses gammes (pas de flash). */
const scales = readStartupScales();

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: LOCALE_ID, useValue: 'fr' },
    // Pages téléchargées en arrière-plan après le démarrage : pas d'attente au premier clic dans le menu.
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' }), withPreloading(PreloadAllModules)),
    provideHttpClient(withFetch(), withInterceptors([csrfInterceptor, errorInterceptor])),
    provideOptimus({
      theme: {
        preset: createAppPreset(scales),
        options: {
          darkModeSelector: '.app-dark',
          cssLayer: { name: 'optimus', order: 'theme, base, optimus' },
        },
      },
      ripple: true,
      translation: OPTIMUS_FR,
    }),
    MessageService,
    ConfirmationService,
  ],
};
