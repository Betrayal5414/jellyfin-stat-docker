import { type WritableSignal, effect, signal } from '@angular/core';

/**
 * Signal mémorisé dans ce navigateur : lu au démarrage, réécrit à chaque changement. Une valeur inconnue
 * (ancienne version, saisie à la main) ou un stockage indisponible (navigation privée, réglages) donne la
 * valeur par défaut ; le choix vaut alors pour la page en cours. À créer dans un contexte d'injection
 * (initialisation d'un champ de composant).
 */
export function storedSignal<T extends string>(key: string, allowed: readonly T[], fallback: T): WritableSignal<T> {
  const value = signal<T>(readStored(key, allowed, fallback));
  effect(() => {
    const current = value();
    try {
      localStorage.setItem(key, current);
    } catch {
      // Stockage plein ou refusé : rien à faire.
    }
  });
  return value;
}

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const stored = localStorage.getItem(key);
    return allowed.find((value) => value === stored) ?? fallback;
  } catch {
    return fallback;
  }
}
