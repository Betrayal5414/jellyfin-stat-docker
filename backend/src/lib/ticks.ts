/**
 * Conversions des « ticks » Jellyfin (unité .NET : 1 tick = 100 ns).
 * Utilisées pour les positions de lecture (PositionTicks) et les durées des médias (RunTimeTicks).
 */

export const TICKS_PER_MILLISECOND = 10_000;
export const TICKS_PER_SECOND = 10_000_000;

function assertValidTicks(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite number, zero or positive (received: ${value}).`);
  }
}

export function ticksToMilliseconds(ticks: number): number {
  assertValidTicks(ticks, 'ticks');
  return Math.floor(ticks / TICKS_PER_MILLISECOND);
}

export function ticksToSeconds(ticks: number): number {
  assertValidTicks(ticks, 'ticks');
  return Math.floor(ticks / TICKS_PER_SECOND);
}

export function secondsToTicks(seconds: number): number {
  assertValidTicks(seconds, 'seconds');
  return Math.round(seconds * TICKS_PER_SECOND);
}

/**
 * Rapport brut position / durée du média, sans plafonnement : une valeur supérieure à 1
 * est conservée telle quelle, l'interprétation relève de la couche statistique.
 * Renvoie `null` si la durée du média est inconnue ou nulle.
 */
export function completionRatio(positionTicks: number, runtimeTicks: number | null): number | null {
  assertValidTicks(positionTicks, 'positionTicks');
  if (runtimeTicks === null || runtimeTicks <= 0 || !Number.isFinite(runtimeTicks)) {
    return null;
  }
  return positionTicks / runtimeTicks;
}
