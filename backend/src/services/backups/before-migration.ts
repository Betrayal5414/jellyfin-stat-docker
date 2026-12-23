/**
 * Sauvegarde avant migration (image Docker) : au démarrage, une base déjà remplie qui attend des migrations
 * est d'abord sauvegardée. Une base neuve (toutes les migrations en attente) ou à jour ne l'est pas.
 * Si la sauvegarde échoue, l'erreur remonte : les migrations ne doivent pas être appliquées.
 *
 * @param pending migrations en attente
 * @param total nombre de migrations connues de cette version
 * @param write écrit la sauvegarde et renvoie le nom du fichier
 * @returns le nom du fichier écrit, ou `null` si aucune sauvegarde n'était nécessaire
 */
export async function backupBeforeMigrations(
  pending: readonly string[],
  total: number,
  write: () => Promise<string>,
): Promise<string | null> {
  if (pending.length === 0 || pending.length >= total) return null;
  return write();
}
