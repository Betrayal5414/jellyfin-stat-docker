/** Chiffre affiché à droite de l'anneau dans le bandeau des chiffres clés. */
export interface KeyFigure {
  label: string;
  /** Valeur déjà mise en forme ; `null` s'affiche « — ». */
  value: string | null;
  hint?: string;
  /** Chargement propre à ce chiffre (sinon celui du bandeau). */
  loading?: boolean;
}
