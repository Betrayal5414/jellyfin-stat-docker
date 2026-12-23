/**
 * Barre fine de la part regardée (`[dt]` de p-progressbar ; le pourcentage est écrit à côté).
 * Gris neutre (palette de surface) et non la couleur d'accent : avec un accent vert (Émeraude, Vert…),
 * le vert de « terminé » ne se distinguerait plus.
 */
export const WATCHED_BAR = { root: { height: '0.375rem' }, value: { background: '{surface.400}' } };
/** Même barre, verte, pour un visionnage terminé. */
export const COMPLETED_BAR = { root: { height: '0.375rem' }, value: { background: '{green.500}' } };
