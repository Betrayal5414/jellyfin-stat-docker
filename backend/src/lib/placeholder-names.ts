/**
 * Noms de remplacement enregistrés en base quand Jellyfin ou l'import Jellystat ne donne pas de nom.
 * Valeurs fixes, gardées en français depuis l'origine (données déjà en base) : l'interface les reconnaît
 * à leur valeur exacte et les affiche dans sa langue. Ne jamais les changer.
 */
export const PLACEHOLDER_NAMES = {
  media: 'Média inconnu',
  user: 'Utilisateur inconnu',
  series: 'Série inconnue',
} as const;
