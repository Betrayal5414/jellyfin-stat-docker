/**
 * Numéros de version de l'application : `0.8`, `0.8.1`, avec ou sans « v » devant (étiquettes des
 * tags). La partie manquante vaut 0 : `0.8` = `0.8.0`.
 */
const VERSION_PATTERN = /^v?(\d+)\.(\d+)(?:\.(\d+))?$/;

export function parseVersion(text: string): [number, number, number] | null {
  const match = VERSION_PATTERN.exec(text.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
}

/** Version sans le « v » : `v0.8.1` donne `0.8.1`. */
export function stripV(tag: string): string {
  return tag.trim().replace(/^v/, '');
}

/** Vrai si `candidate` est strictement plus récente que `current` ; faux si l'une est illisible. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) {
    if (a[i]! !== b[i]!) return a[i]! > b[i]!;
  }
  return false;
}
