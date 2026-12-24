import type { ThemeMode } from '../../interfaces/theme-mode';

/** Les trois modes, dans l'ordre du menu et de Paramètres → Apparence. */
export const THEME_MODES: readonly { label: string; value: ThemeMode; icon: string; hint: string }[] = [
  { label: $localize`Clair`, value: 'light', icon: 'ti ti-sun', hint: $localize`Fond clair` },
  { label: $localize`Sombre`, value: 'dark', icon: 'ti ti-moon', hint: $localize`Fond sombre` },
  { label: $localize`Système`, value: 'system', icon: 'ti ti-device-desktop', hint: $localize`Suit le réglage de l’appareil` },
];
