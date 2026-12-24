import type { EnvironmentProviders, Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ConfirmationService, MessageService, type Translation } from '@openng/optimus-ui/api';
import { provideOptimus } from '@openng/optimus-ui/config';
import axe from 'axe-core';
import { OPTIMUS_FR } from '../app/core/i18n/optimus-fr';
import { AppPreset } from '../app/core/theme/preset';

/** Configuration d'Optimus identique à l'application (thème, textes français, notifications, confirmations). */
export function provideTestOptimus(translation: Translation = OPTIMUS_FR): (Provider | EnvironmentProviders)[] {
  return [
    provideOptimus({ theme: { preset: AppPreset, options: { darkModeSelector: '.app-dark' } }, translation }),
    MessageService,
    ConfirmationService,
  ];
}

/** Répond aussitôt à toute demande de confirmation (`ConfirmationService`) : accepte ou annule. */
export function answerConfirmations(accept: boolean): void {
  const service = TestBed.inject(ConfirmationService);
  vi.spyOn(service, 'confirm').mockImplementation((confirmation) => {
    if (accept) confirmation.accept?.();
    else confirmation.reject?.();
    return service;
  });
}

/**
 * Contrôle d'accessibilité AXE d'un élément rendu. Le contraste des couleurs n'est pas mesurable
 * sans rendu réel (jsdom) : la règle est désactivée ; les couleurs viennent du preset Optimus.
 * Renvoie la liste lisible des violations (vide si aucune).
 */
export async function axeViolations(element: Element): Promise<string[]> {
  const result = await axe.run(element, {
    resultTypes: ['violations'],
    rules: { 'color-contrast': { enabled: false } },
  });
  return result.violations.map(
    (violation) => `${violation.id} (${violation.impact ?? '?'}) : ${violation.help} → ${violation.nodes.map((node) => node.target.join(' ')).join(' | ')}`,
  );
}

/**
 * Doublure de `ResizeObserver`, absent de jsdom : les onglets défilants d'Optimus (p-tabs
 * `scrollable`) l'utilisent pour afficher leurs flèches.
 */
export function stubResizeObserver(): void {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver;
  }
}

/**
 * Simule la largeur d'un téléphone (ou d'un ordinateur) : doublure de `matchMedia`, absent de jsdom.
 * Renvoie une fonction qui change la réponse, comme une rotation de l'écran.
 */
export function stubPhone(phone: boolean): (phone: boolean) => void {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const list = {
    matches: phone,
    addEventListener: (_: string, listener: (event: { matches: boolean }) => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: (event: { matches: boolean }) => void) => listeners.delete(listener),
  };
  vi.stubGlobal('matchMedia', () => list);
  return (value) => {
    list.matches = value;
    for (const listener of listeners) listener({ matches: value });
  };
}
