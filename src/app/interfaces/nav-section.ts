import type { NavItem } from './nav-item';

/** Groupe d'entrées du menu principal, avec son titre. */
export interface NavSection {
  label: string;
  items: readonly NavItem[];
}
