/** Entrée du menu principal. Les pages pas encore construites affichent « Bientôt disponible ». */
export interface NavItem {
  label: string;
  /** Classe d'icône Tabler (décision D5). */
  icon: string;
  /** Chemin de la route (sans barre oblique). */
  path: string;
  /** Ce que la page présentera. */
  description: string;
  /** Phase du plan qui construit la page. */
  phase: number;
}
