import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

/**
 * Lecture d'un export JSONL Jellystat ligne par ligne, sans charger le fichier en mémoire.
 * Format : `{"type":"table","table":"<nom>"}` annonce une table, puis
 * `{"type":"row","table":"<nom>","data":{…}}` pour chaque enregistrement.
 * Une ligne illisible est signalée et la lecture continue.
 */

export type JsonlRecord =
  | { kind: 'table'; lineNo: number; table: string }
  | { kind: 'row'; lineNo: number; table: string; data: unknown; raw: string }
  | { kind: 'invalid'; lineNo: number; reason: string; raw: string };

const EXCERPT_LENGTH = 300;

export function excerpt(raw: string): string {
  return raw.length > EXCERPT_LENGTH ? `${raw.slice(0, EXCERPT_LENGTH)}…` : raw;
}

export async function* readJellystatJsonl(path: string): AsyncGenerator<JsonlRecord> {
  const lines = createInterface({ input: createReadStream(path, { encoding: 'utf8' }), crlfDelay: Infinity });
  let lineNo = 0;
  for await (const line of lines) {
    lineNo += 1;
    if (line.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      yield { kind: 'invalid', lineNo, reason: `JSON invalide : ${error instanceof Error ? error.message : String(error)}`, raw: line };
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null || !('type' in parsed) || !('table' in parsed) || typeof parsed.table !== 'string') {
      yield { kind: 'invalid', lineNo, reason: 'objet sans « type » ou « table »', raw: line };
      continue;
    }
    if (parsed.type === 'table') {
      yield { kind: 'table', lineNo, table: parsed.table };
    } else if (parsed.type === 'row' && 'data' in parsed) {
      yield { kind: 'row', lineNo, table: parsed.table, data: parsed.data, raw: line };
    } else {
      yield { kind: 'invalid', lineNo, reason: `type de ligne inconnu : ${String(parsed.type)}`, raw: line };
    }
  }
}

/** Empreinte SHA-256 du fichier, calculée en flux (détection d'un fichier déjà importé). */
export async function fileSha256(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}
