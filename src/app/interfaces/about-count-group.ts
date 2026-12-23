/** Groupe de compteurs de la base (Paramètres → À propos) : Catalogue, Lectures ou Stockage. */
export interface AboutCountGroup {
  title: string;
  entries: { label: string; value: string }[];
}
