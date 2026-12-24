import { clearTranslations, loadTranslations } from '@angular/localize';
import { setActiveLanguage } from '../app/core/i18n/active-language';
import english from '../locale/messages.en.json';
import french from '../locale/messages.json';

/**
 * Écrans en anglais dans les tests (fichiers `*.en.spec.ts`) : appeler `loadEnglish()` dans `beforeAll`, puis
 * importer le composant et `test-helpers` par `await import(…)`, pour que leurs textes `$localize` de niveau
 * module soient évalués après le chargement des traductions. `restoreFrench()` dans `afterAll`.
 */
export function loadEnglish(): void {
  loadTranslations(english.translations as Record<string, string>);
  setActiveLanguage('en');
}

export function restoreFrench(): void {
  clearTranslations();
  setActiveLanguage('fr');
}

const FRENCH_LETTERS = /[àâäçéèêëîïôöùûüÿœæÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸŒÆ]/;
const FRENCH_WORDS = /(^|[\s(«·\d])(le|la|les|des|du|une|et|aucun|aucune|jamais|visionnages?|lectures?|appareils|canaux|contenu)(?=[\s,.)»]|$)/i;
const ENGLISH_TEXTS = new Set(Object.values(english.translations).map((text) => text.trim()));
/** Textes sources (français) sans valeur à insérer, absents de l'anglais : « Langue », « Mesure »… */
const FRENCH_TEXTS = new Set(
  Object.values(french.translations)
    .map((text) => text.trim())
    .filter((text) => !text.includes('{$') && !ENGLISH_TEXTS.has(text)),
);

function isFrench(text: string): boolean {
  return FRENCH_TEXTS.has(text) || FRENCH_LETTERS.test(text) || FRENCH_WORDS.test(text);
}

/** Échoue si un texte affiché ou un libellé d'accessibilité de l'élément semble français (données de test `allowed` retirées). */
export function expectNoFrench(element: HTMLElement, allowed: readonly string[] = []): void {
  const texts: string[] = [];
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node.textContent ?? '');
  for (const node of element.querySelectorAll('[aria-label], [title], [placeholder]')) {
    for (const name of ['aria-label', 'title', 'placeholder']) texts.push(node.getAttribute(name) ?? '');
  }
  expectNoFrenchText(texts, allowed);
}

/** Échoue si l'un des textes semble français (données de test `allowed` retirées). */
export function expectNoFrenchText(texts: readonly string[], allowed: readonly string[] = []): void {
  const french = texts
    .map((text) => allowed.reduce((rest, value) => rest.split(value).join(' '), text).trim())
    .filter((text) => text !== '' && isFrench(text));
  expect(french, 'textes français restants').toEqual([]);
}
