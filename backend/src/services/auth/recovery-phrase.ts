import { randomInt, timingSafeEqual } from 'node:crypto';
import { sha256Hex } from '../../lib/hash.js';
import { RECOVERY_WORDS } from './recovery-words-fr.js';

/**
 * Phrase de secours du compte (01/12/2026) : 12 mots tirés au hasard dans la liste française de
 * BIP-39 (2 048 mots, 11 bits chacun : 132 bits d'aléa). Seule l'empreinte SHA-256 de sa forme
 * canonique est gardée : avec autant d'aléa, un hachage lent n'apporterait rien.
 *
 * Saisie tolérante : majuscules, accents (é = e) et séparateurs (espaces, tirets, virgules, retours à
 * la ligne, numéros « 1. ») sont ignorés, et un mot peut être abrégé à ses quatre premières lettres
 * (elles suffisent à le reconnaître dans cette liste).
 */

export const RECOVERY_PHRASE_WORDS = 12;

/** Mot sans accents ni majuscules (« Élève » → « eleve »). */
const plain = (word: string) => word.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

const BY_PLAIN = new Map(RECOVERY_WORDS.map((word) => [plain(word), word]));
const BY_PREFIX = new Map(RECOVERY_WORDS.map((word) => [plain(word).slice(0, 4), word]));

/** Tire une nouvelle phrase (mots en minuscules, accentués). */
export function generatePhrase(): string[] {
  return Array.from({ length: RECOVERY_PHRASE_WORDS }, () => RECOVERY_WORDS[randomInt(RECOVERY_WORDS.length)]!);
}

/** Mot de la liste correspondant à une saisie (mot entier ou ses quatre premières lettres), sinon `null`. */
function resolveWord(token: string): string | null {
  const exact = BY_PLAIN.get(token);
  if (exact) return exact;
  if (token.length < 4) return null;
  const word = BY_PREFIX.get(token.slice(0, 4));
  // Une abréviation doit rester le début du mot (« abei » ou « abeil » pour « abeille »).
  return word && plain(word).startsWith(token) ? word : null;
}

/**
 * Forme canonique d'une phrase saisie : ses 12 mots de la liste, séparés par une espace ; `null` si
 * un mot est inconnu ou si le nombre de mots ne va pas.
 */
export function canonicalPhrase(input: string): string | null {
  const tokens = plain(input)
    .split(/[^a-z]+/)
    .filter((token) => token.length > 0);
  if (tokens.length !== RECOVERY_PHRASE_WORDS) return null;
  const words = tokens.map(resolveWord);
  return words.every((word) => word !== null) ? words.join(' ') : null;
}

/** Empreinte d'une phrase (mots de la liste, sans accents, séparés par une espace). */
export function phraseHash(words: readonly string[]): string {
  return sha256Hex(words.map(plain).join(' '));
}

/** La saisie correspond-elle à l'empreinte enregistrée ? (comparaison à temps constant) */
export function matchesPhrase(input: string, expectedHash: string): boolean {
  const canonical = canonicalPhrase(input);
  if (canonical === null) return false;
  const given = Buffer.from(phraseHash(canonical.split(' ')));
  const expected = Buffer.from(expectedHash);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
