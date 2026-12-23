/** Icônes d'état des paramètres (bilan Jellyfin, tâches et journal de synchronisation), couleur comprise. */
export const STATE_ICONS = {
  ok: 'ti ti-circle-check text-green-700 dark:text-green-400',
  warn: 'ti ti-alert-triangle text-orange-700 dark:text-orange-400',
  error: 'ti ti-alert-circle text-red-700 dark:text-red-400',
  waiting: 'ti ti-loader-2 animate-spin motion-reduce:animate-none text-muted-color',
  unknown: 'ti ti-circle-dashed text-muted-color',
} as const;
