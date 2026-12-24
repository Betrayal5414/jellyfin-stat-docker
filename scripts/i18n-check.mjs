#!/usr/bin/env node
// Contrôle des traductions de l'interface (npm run i18n:check) :
// 1. les textes extraits (ng extract-i18n) correspondent à src/locale/messages.json, versionné ;
// 2. chaque texte a sa traduction dans src/locale/messages.<langue>.json, sans traduction en trop et avec les
//    mêmes valeurs à insérer ({$…}) ;
// 3. aucun texte oublié : texte ou attribut affiché sans marque i18n dans les gabarits, chaîne accentuée hors
//    $localize dans le TypeScript (heuristique ; exceptions dans scripts/i18n-exceptions.json).
// Usage : node scripts/i18n-check.mjs [--extracted <messages.json extrait>] [--scan <dossier>…]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LOCALE_DIR = join(ROOT, 'src', 'locale');
const TRANSLATED_LANGUAGES = ['en'];

/** Lettres accentuées du français : indice d'un texte français dans le TypeScript. */
const FRENCH_LETTER = /[àâäçéèêëîïôöùûüÿœæÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸŒÆ]/;
/** Une lettre (texte lisible dans un gabarit). */
const LETTER = /\p{L}/u;
/** Attributs affichés ou lus par les lecteurs d'écran : une valeur littérale doit être marquée i18n-<attribut>. */
const DISPLAYED_ATTRIBUTES = new Set([
  'label', 'header', 'subheader', 'title', 'placeholder', 'aria-label', 'ptooltip', 'alt', 'emptymessage',
  'emptyfiltermessage', 'arialabel', 'closearialabel', 'legend', 'acceptlabel', 'rejectlabel', 'chooselabel',
  'uploadlabel', 'cancellabel', 'summary', 'detail', 'tooltip', 'message', 'ariacloselabel', 'carousellabel',
]);
const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

const placeholders = (text) => (text.match(/\{\$[A-Za-z0-9_]+\}/g) ?? []).sort().join(' ');

/** Écarts entre les textes source et une traduction. */
export function compareTranslations(source, translations) {
  const issues = [];
  for (const [id, text] of Object.entries(source)) {
    if (!(id in translations)) issues.push(`traduction manquante : ${id} (« ${text} »)`);
    else if (placeholders(text) !== placeholders(translations[id])) {
      issues.push(`valeurs à insérer différentes : ${id} (« ${text} » → « ${translations[id]} ») ; attendu ${placeholders(text) || 'aucune'}`);
    }
  }
  for (const id of Object.keys(translations)) if (!(id in source)) issues.push(`traduction inutile : ${id}`);
  return issues;
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

const FRENCH_WORD = /(^|[\s'’(«])(de|du|des|le|la|les|sur|et|un|une|en|au|aux|par|pour|sans)(?=[\s,.)»]|$)/i;
/** Mot à majuscule initiale (« Masquer ») : texte affiché, sauf comparé à une valeur (`type === 'Movie'`). */
const CAPITALIZED = /^\s*[A-ZÀ-Ý][a-zà-ÿ]+/;

/** Textes français écrits entre apostrophes dans une expression de gabarit (liaison, interpolation). */
function expressionTexts(expression) {
  const texts = [];
  for (const match of expression.matchAll(/'((?:[^'\\]|\\.)*)'/g)) {
    const text = match[1];
    const before = expression.slice(0, match.index);
    const after = expression.slice(match.index + match[0].length);
    const compared = /[!=]==?\s*$/.test(before) || /^\s*[!=]==?/.test(after);
    if (!LETTER.test(text) || /^ti ti-/.test(text)) continue;
    if (FRENCH_LETTER.test(text) || FRENCH_WORD.test(text) || (!compared && CAPITALIZED.test(text))) texts.push(text.trim());
  }
  return texts;
}

/** Retire les en-têtes de blocs à condition (`@if (…) {`), quelle que soit la profondeur des parenthèses. */
function withoutBlockConditions(raw) {
  const opening = /@(if|else if|for|switch|case)\s*\(/g;
  let result = '';
  let from = 0;
  for (let match = opening.exec(raw); match; match = opening.exec(raw)) {
    let index = opening.lastIndex;
    for (let depth = 1; index < raw.length && depth > 0; index++) {
      if (raw[index] === '(') depth++;
      else if (raw[index] === ')') depth--;
    }
    result += `${raw.slice(from, match.index)} `;
    from = index;
    opening.lastIndex = index;
  }
  return result + raw.slice(from);
}

/** Texte lisible d'un nœud de gabarit, sans interpolations, blocs de contrôle ni entités. */
function readableText(raw) {
  return withoutBlockConditions(raw.replace(/\{\{[\s\S]*?\}\}/g, ' '))
    .replace(/@(else|default|empty|placeholder|loading|defer)\s*(\([^)]*\))?\s*\{/g, ' ')
    .replace(/@let\s+[^;]*;/g, ' ')
    .replace(/[{}]/g, ' ')
    .replace(/&[a-z]+;|&#\d+;/gi, ' ');
}

/** Attributs d'une balise ouvrante : [nom, valeur ou null, position]. */
function attributesOf(tagSource) {
  const attributes = [];
  const pattern = /([^\s=/>]+)(?:\s*=\s*("([^"]*)"|'([^']*)'))?/g;
  let match;
  pattern.lastIndex = tagSource.match(/^<[^\s/>]+/)[0].length;
  while ((match = pattern.exec(tagSource))) attributes.push([match[1], match[3] ?? match[4] ?? null]);
  return attributes;
}

/** Textes et attributs affichés sans marque de traduction dans un gabarit Angular. */
export function scanTemplate(template, file) {
  const issues = [];
  const stack = []; // { name, i18n }
  const translated = () => stack.some((element) => element.i18n);
  const tokens = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+/g;
  let match;
  while ((match = tokens.exec(template))) {
    const [token, closing, opening] = match;
    if (token.startsWith('<!--')) continue;
    if (closing) {
      const index = stack.map((element) => element.name).lastIndexOf(closing.toLowerCase());
      if (index >= 0) stack.length = index;
      continue;
    }
    if (opening) {
      const attributes = attributesOf(token);
      const names = new Set(attributes.map(([name]) => name.toLowerCase()));
      for (const [name, value] of attributes) {
        const key = name.toLowerCase();
        if (value !== null && /^[[(*]/.test(name)) {
          for (const text of expressionTexts(value)) issues.push(`${file}:${lineOf(template, match.index)}: texte « ${text} » dans l'expression ${name}`);
        }
        const shown = DISPLAYED_ATTRIBUTES.has(key) || (key === 'value' && opening.toLowerCase() === 'p-tag');
        if (shown && value !== null && LETTER.test(value) && !names.has(`i18n-${key}`)) {
          issues.push(`${file}:${lineOf(template, match.index)}: attribut ${name}="${value}" sans i18n-${name}`);
        }
      }
      const selfClosing = /\/\s*>$/.test(token) || VOID_ELEMENTS.has(opening.toLowerCase());
      if (!selfClosing) stack.push({ name: opening.toLowerCase(), i18n: names.has('i18n') });
      continue;
    }
    for (const interpolation of token.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
      for (const text of expressionTexts(interpolation[1])) {
        issues.push(`${file}:${lineOf(template, match.index + interpolation.index)}: texte « ${text} » dans une interpolation`);
      }
    }
    if (!translated()) {
      const text = readableText(token);
      if (LETTER.test(text)) issues.push(`${file}:${lineOf(template, match.index)}: texte non marqué « ${text.trim().replace(/\s+/g, ' ')} »`);
    }
  }
  return issues;
}

/** Chaînes accentuées hors $localize dans un fichier TypeScript. */
export function scanTypeScript(source, file) {
  const issues = [];
  let i = 0;
  const report = (start, text) => issues.push(`${file}:${lineOf(source, start)}: chaîne hors $localize « ${text} »`);

  /** Lit un gabarit `…` à partir de i (sur le `), en lisant les expressions ${…} ; renvoie la fin. */
  function readTemplate(start, tagged) {
    let j = start + 1;
    let chunk = '';
    while (j < source.length && source[j] !== '`') {
      if (source[j] === '\\') {
        chunk += source.slice(j, j + 2);
        j += 2;
      } else if (source[j] === '$' && source[j + 1] === '{') {
        j = readCode(j + 2, '}');
      } else {
        chunk += source[j];
        j += 1;
      }
    }
    if (!tagged && FRENCH_LETTER.test(chunk)) report(start, chunk.trim());
    return j + 1;
  }

  /** Lit du code jusqu'au délimiteur fermant (accolades équilibrées) ; renvoie la position après lui. */
  function readCode(start, closer) {
    let j = start;
    let depth = 0;
    while (j < source.length) {
      const c = source[j];
      if (c === '/' && source[j + 1] === '/') {
        j = source.indexOf('\n', j);
        if (j < 0) return source.length;
      } else if (c === '/' && source[j + 1] === '*') {
        j = source.indexOf('*/', j + 2);
        if (j < 0) return source.length;
        j += 2;
      } else if (c === '\'' || c === '"') {
        let k = j + 1;
        while (k < source.length && source[k] !== c && source[k] !== '\n') k += source[k] === '\\' ? 2 : 1;
        const text = source.slice(j + 1, k);
        if (FRENCH_LETTER.test(text)) report(j, text);
        j = k + 1;
      } else if (c === '`') {
        const tagged = /\$localize\s*$/.test(source.slice(Math.max(0, j - 12), j));
        j = readTemplate(j, tagged);
      } else if (c === '{') {
        depth += 1;
        j += 1;
      } else if (c === closer && depth === 0) {
        return j + 1;
      } else {
        if (c === '}') depth -= 1;
        j += 1;
      }
    }
    return j;
  }

  i = readCode(0, null);
  return issues;
}

/** Exceptions : « chemin » (fichier entier) ou « chemin::texte » (texte précis). */
export function isExcepted(file, issue, exceptions) {
  return Object.keys(exceptions).some((key) => {
    const [path, text] = key.split('::');
    return path === file && (text === undefined || issue.includes(text));
  });
}

function filesUnder(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

function main(args) {
  const extractedIndex = args.indexOf('--extracted');
  const scanIndex = args.indexOf('--scan');
  const scanDirs = scanIndex >= 0 ? args.slice(scanIndex + 1).filter((arg) => !arg.startsWith('--')) : ['src/app'];
  const issues = [];

  if (extractedIndex >= 0) {
    const extracted = readJson(args[extractedIndex + 1]).translations;
    const committed = readJson(join(LOCALE_DIR, 'messages.json')).translations;
    if (JSON.stringify(extracted) !== JSON.stringify(committed)) issues.push('src/locale/messages.json n’est pas à jour : lancer npm run i18n:extract');
    for (const language of TRANSLATED_LANGUAGES) {
      const translations = readJson(join(LOCALE_DIR, `messages.${language}.json`)).translations;
      issues.push(...compareTranslations(extracted, translations).map((issue) => `messages.${language}.json : ${issue}`));
    }
  }

  const exceptions = readJson(join(ROOT, 'scripts', 'i18n-exceptions.json'));
  delete exceptions.$commentaire;
  for (const dir of scanDirs) {
    for (const path of filesUnder(join(ROOT, dir))) {
      const file = relative(ROOT, path).split(sep).join('/');
      if (file.endsWith('.spec.ts') || file.startsWith('src/testing/')) continue;
      const scan = file.endsWith('.html') ? scanTemplate : file.endsWith('.ts') ? scanTypeScript : null;
      if (!scan) continue;
      issues.push(...scan(readFileSync(path, 'utf8'), file).filter((issue) => !isExcepted(file, issue, exceptions)));
    }
  }

  for (const issue of issues) console.error(issue);
  console.log(issues.length ? `${issues.length} problème(s) de traduction.` : 'Traductions complètes.');
  process.exitCode = issues.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
