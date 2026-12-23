/** Thème de la liste de Paramètres → Apparence et du menu : thème de l'application, d'éditeur ou enregistré. */
export interface ThemeEntry {
  id: string;
  name: string;
  kind: 'app' | 'editor' | 'custom';
}
