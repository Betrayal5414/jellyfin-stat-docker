import type { ThemeMode } from '../../interfaces/theme-mode';

/** Les trois modes, dans l'ordre du menu et de Paramètres → Apparence. */
export const THEME_MODES: readonly { label: string; value: ThemeMode; icon: string; hint: string }[] = [
  { label: 'Clair', value: 'light', icon: 'ti ti-sun', hint: 'Fond clair' },
  { label: 'Sombre', value: 'dark', icon: 'ti ti-moon', hint: 'Fond sombre' },
  { label: 'Système', value: 'system', icon: 'ti ti-device-desktop', hint: 'Suit le réglage de l’appareil' },
];
