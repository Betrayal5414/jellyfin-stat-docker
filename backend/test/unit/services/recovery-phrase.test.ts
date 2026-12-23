import { describe, expect, it } from 'vitest';
import { canonicalPhrase, generatePhrase, matchesPhrase, phraseHash, RECOVERY_PHRASE_WORDS } from '../../../src/services/auth/recovery-phrase.js';
import { RECOVERY_WORDS } from '../../../src/services/auth/recovery-words-fr.js';

const plain = (word: string) => word.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

describe('liste de mots (BIP-39, français)', () => {
  it('compte 2 048 mots en NFC, distincts sans leurs accents et dès leurs quatre premières lettres', () => {
    expect(RECOVERY_WORDS).toHaveLength(2048);
    expect(RECOVERY_WORDS.every((word) => word === word.normalize('NFC') && /^[a-zéè]{5,8}$/.test(word))).toBe(true);
    expect(new Set(RECOVERY_WORDS.map(plain)).size).toBe(2048);
    expect(new Set(RECOVERY_WORDS.map((word) => plain(word).slice(0, 4))).size).toBe(2048);
  });
});

describe('phrase de secours', () => {
  const phrase = ['abeille', 'élève', 'zèbre', 'acajou', 'wagon', 'yacht', 'adéquat', 'zeste', 'voyage', 'abolir', 'académie', 'zoologie'];

  it('tire 12 mots de la liste', () => {
    const words = generatePhrase();
    expect(words).toHaveLength(RECOVERY_PHRASE_WORDS);
    expect(words.every((word) => RECOVERY_WORDS.includes(word))).toBe(true);
    // 132 bits d'aléa : deux tirages identiques n'arrivent pas.
    expect(generatePhrase().join(' ')).not.toBe(words.join(' '));
  });

  it('lit la saisie sans tenir compte des majuscules, accents, séparateurs et numéros, et accepte les mots abrégés', () => {
    const expected = phrase.join(' ');
    expect(canonicalPhrase(phrase.join(' '))).toBe(expected);
    expect(canonicalPhrase('ABEILLE, ELEVE - ZEBRE\n4. acajou 5) wagon yacht adequat zeste voyage abolir academie zoologie')).toBe(expected);
    expect(canonicalPhrase('abei elev zebr acaj wago yach adeq zest voya abol acad zool')).toBe(expected);
  });

  it('refuse un mot inconnu, une abréviation trop courte ou fausse, et un nombre de mots incorrect', () => {
    expect(canonicalPhrase([...phrase.slice(0, 11), 'ordinateur'].join(' '))).toBeNull();
    expect(canonicalPhrase([...phrase.slice(0, 11), 'zoo'].join(' '))).toBeNull();
    // « zoolx » commence comme « zoologie » mais n'en est pas le début.
    expect(canonicalPhrase([...phrase.slice(0, 11), 'zoolx'].join(' '))).toBeNull();
    expect(canonicalPhrase(phrase.slice(0, 11).join(' '))).toBeNull();
    expect(canonicalPhrase([...phrase, 'abeille'].join(' '))).toBeNull();
  });

  it('compare l’empreinte : bon ordre exigé', () => {
    const hash = phraseHash(phrase);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(matchesPhrase('ABEILLE ELEVE ZEBRE acajou wagon yacht adequat zeste voyage abolir academie zoologie', hash)).toBe(true);
    expect(matchesPhrase([...phrase.slice(1), phrase[0]].join(' '), hash)).toBe(false);
    expect(matchesPhrase('n’importe quoi', hash)).toBe(false);
  });
});
