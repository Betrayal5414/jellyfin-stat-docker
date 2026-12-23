/** Ligne du tableau d'une lecture : la piste dans le fichier d'origine, puis telle qu'envoyée au lecteur. */
export interface TranscodingRow {
  /** « Vidéo », « Audio », « Sous-titres », « Conteneur », « Débit », « Accélération ». */
  label: string;
  /** Valeur dans le fichier d'origine ; `null` si inconnue (« — »). */
  source: string | null;
  /** Valeur envoyée au lecteur ; `null` si inconnue (« — »). */
  sent: string | null;
  /** `converted` : convertie (étiquette orange) ; `plain` : transmise telle quelle ou sans objet. */
  status: 'converted' | 'plain';
}
