import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject } from '@angular/core';

/** Contrôle d'un rafraîchissement périodique (lecture seule de son état, pour l'affichage et les tests). */
export interface VisiblePolling {
  /** Vrai tant que le rafraîchissement tourne (onglet visible). */
  readonly running: () => boolean;
}

/**
 * Exécute `action` toutes les `intervalMs` tant que l'onglet est visible (décision D3 : polling HTTP
 * toutes les 3 s). Onglet masqué : plus aucun appel. Retour sur l'onglet : un appel immédiat, puis la
 * reprise du rythme. Tout s'arrête à la destruction du composant. À appeler dans un contexte
 * d'injection (constructeur, initialiseur de champ).
 */
export function pollWhileVisible(action: () => void, intervalMs: number): VisiblePolling {
  const document = inject(DOCUMENT);
  const view = document.defaultView;
  let timer: ReturnType<typeof setInterval> | null = null;

  const stop = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  const start = () => {
    if (timer !== null || !view) return;
    timer = view.setInterval(action, intervalMs);
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      stop();
    } else if (timer === null) {
      action();
      start();
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  if (document.visibilityState !== 'hidden') start();
  inject(DestroyRef).onDestroy(() => {
    stop();
    document.removeEventListener('visibilitychange', onVisibilityChange);
  });
  return { running: () => timer !== null };
}
