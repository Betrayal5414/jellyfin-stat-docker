import type { ShareMeasure } from '../../interfaces/share-measure';
import type { ShareStyle } from '../../interfaces/share-style';

/** Clé de stockage de la mesure des répartitions : temps ou nombre (choix propre à ce navigateur). */
export const SHARE_MEASURE_STORAGE_KEY = 'jfs-share-measure';
export const DEFAULT_SHARE_MEASURE: ShareMeasure = 'time';
export const SHARE_MEASURES: readonly ShareMeasure[] = ['time', 'count'];

/** Clé de stockage de la présentation des répartitions (choix propre à ce navigateur). */
export const SHARE_STYLE_STORAGE_KEY = 'jfs-share-style';
export const DEFAULT_SHARE_STYLE: ShareStyle = 'stacked';

/** Les présentations proposées dans Paramètres → Apparence. */
export const SHARE_STYLES: readonly { id: ShareStyle; name: string; hint: string }[] = [
  { id: 'stacked', name: $localize`Barre empilée`, hint: $localize`Une barre qui fait 100 %, puis une légende` },
  { id: 'filled', name: $localize`Barres pleines`, hint: $localize`Une barre par entrée, texte dedans` },
  { id: 'ring', name: $localize`Anneau`, hint: $localize`Les parts en anneau, le total au centre` },
  { id: 'thin', name: $localize`Barres fines`, hint: $localize`Part et nom, un trait fin dessous` },
];
