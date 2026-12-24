/// <reference types="@angular/localize" />

import { LANGUAGE_LOADERS } from './app/core/i18n/language-loaders';
import { prepareLanguage } from './app/core/i18n/startup-language';

/** Stockage du navigateur, s'il est accessible (navigation privée, réglages). */
function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// Langue d'abord, application ensuite : aucun import statique du code de l'application ici, sinon ses textes
// `$localize` seraient évalués avant le chargement des traductions.
prepareLanguage(document, browserStorage(), navigator.languages, LANGUAGE_LOADERS)
  .then((language) => import('./bootstrap').then(({ bootstrap }) => bootstrap(language)))
  .catch((err) => console.error(err));
