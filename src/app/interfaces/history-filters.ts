/** Filtres de la page Historique (toute la base, sans période) ; `null` ou liste vide = pas de filtre. */
export interface HistoryFilters {
  search: string;
  /** Utilisateurs choisis (un ou plusieurs). */
  userIds: string[];
  libraryId: string | null;
  /** Recherche dans le titre du média et le nom de la série (entonnoir de la colonne Média). */
  mediaSearch: string;
  client: string | null;
  playMethod: string | null;
  /** Afficher les lectures courtes (non comptées dans les statistiques). */
  includeShort: boolean;
  /** Afficher aussi les lectures masquées (hors statistiques). */
  includeHidden: boolean;
}
