/**
 * Une ligne du bilan de la connexion à Jellyfin (Paramètres → Jellyfin) : serveur, clé API, suivi
 * en direct, enregistrement des lectures, rattrapage.
 */
export interface ConnectionCheck {
  label: string;
  /** Précision (« Jellyfin 12.4.0 · « Maison » », message d'erreur…) ; affichée sous le libellé seulement en cas d'erreur ou d'avertissement. */
  detail: string;
  /** Valeur courte à droite (« 42 ms », « 18:00 »…). */
  value: string | null;
  /** ok : vérifié ; warn : à surveiller ; error : en panne ; waiting : vérification en cours ; unknown : pas encore vu. */
  state: 'ok' | 'warn' | 'error' | 'waiting' | 'unknown';
}
