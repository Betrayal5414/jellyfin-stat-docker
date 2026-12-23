import { randomInt, timingSafeEqual } from 'node:crypto';

/**
 * Code à usage unique du premier lancement (code de configuration écrit dans les journaux du
 * backend). Le mot de passe oublié passe par la phrase de secours (`recovery-phrase.ts`).
 *
 * Alphabet sans I, O, 0 ni 1 (confusions à la lecture). 32 symboles, 12 tirages : 60 bits.
 */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 12;

/** Majuscules, sans espaces ni tirets : « abcd-efgh-jkmn » et « ABCDEFGHJKMN » sont équivalents. */
export function normalizeCode(value: string): string {
  return value.toUpperCase().replace(/[\s-]+/g, '');
}

/** Présentation par groupes de quatre : ABCD-EFGH-JKMN. */
export function formatCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? code;
}

export function generateCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

/** Comparaison à temps constant de deux codes déjà normalisés. */
export function sameCode(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
