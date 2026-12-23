/**
 * Classement « olympique » : le rang d'une valeur vaut 1 + le nombre de valeurs strictement plus
 * grandes. Les ex aequo partagent le rang et le suivant est décalé (10, 10, 5 → 1, 1, 3).
 * Les valeurs nulles ou négatives n'ont pas de rang (`null`).
 */
export function competitionRanks(values: readonly number[]): (number | null)[] {
  const ranked = values.filter((value) => value > 0).sort((a, b) => b - a);
  const firstIndex = new Map<number, number>();
  ranked.forEach((value, index) => {
    if (!firstIndex.has(value)) firstIndex.set(value, index);
  });
  return values.map((value) => (value > 0 ? (firstIndex.get(value) ?? 0) + 1 : null));
}
