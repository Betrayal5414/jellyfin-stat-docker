import { DOCUMENT, DestroyRef, type Signal, inject, signal } from '@angular/core';

/** Largeur d'un téléphone : même seuil que les classes `max-sm:` et `sm:` de Tailwind (40rem). */
const PHONE = '(width < 40rem)';
/** Téléphone ou tablette : cartes empilées, même seuil que les classes `lg:` de Tailwind (64rem). */
const STACKED = '(width < 64rem)';

/**
 * Vrai sur un écran de téléphone, et suit la rotation ou le redimensionnement. Réservé à ce que le CSS
 * ne sait pas faire (choisir un graphique plutôt qu'un autre) ; pour la mise en page, les classes
 * `max-sm:` suffisent. À appeler dans un contexte d'injection (initialisation d'un champ de composant).
 */
export function phoneLayout(): Signal<boolean> {
  return mediaQuery(PHONE);
}

/**
 * Vrai tant que les grilles `lg:` n'ont qu'une colonne (téléphone et tablette) : pour changer l'ordre des
 * cartes, dans la page comme pour le clavier et les lecteurs d'écran. Mêmes conditions d'appel.
 */
export function stackedLayout(): Signal<boolean> {
  return mediaQuery(STACKED);
}

function mediaQuery(condition: string): Signal<boolean> {
  const view = inject(DOCUMENT).defaultView;
  if (typeof view?.matchMedia !== 'function') return signal(false).asReadonly();
  const query = view.matchMedia(condition);
  const matches = signal(query.matches);
  const update = (event: { matches: boolean }) => matches.set(event.matches);
  query.addEventListener('change', update);
  inject(DestroyRef).onDestroy(() => query.removeEventListener('change', update));
  return matches.asReadonly();
}
