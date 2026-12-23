import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { excerpt, fileSha256, readJellystatJsonl, type JsonlRecord } from '../../../src/importers/jellystat/reader.js';
import { itemSchema, playbackSchema } from '../../../src/importers/jellystat/schemas.js';

const dir = mkdtempSync(path.join(tmpdir(), 'jfs-jsonl-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function file(name: string, content: string): string {
  const target = path.join(dir, name);
  writeFileSync(target, content);
  return target;
}

async function readAll(target: string): Promise<JsonlRecord[]> {
  const records: JsonlRecord[] = [];
  for await (const record of readJellystatJsonl(target)) records.push(record);
  return records;
}

describe('lecture JSONL Jellystat', () => {
  it('distingue en-têtes de table, lignes et lignes illisibles, en gardant les numéros de ligne', async () => {
    const target = file(
      'mixte.jsonl',
      [
        '{"type":"table","table":"jf_users"}',
        '{"type":"row","table":"jf_users","data":{"Id":"x"}}',
        '',
        '{pas du json',
        '{"type":"row","data":{}}',
        '{"type":"autre","table":"jf_users"}',
        '42',
      ].join('\r\n'),
    );
    const records = await readAll(target);
    expect(records.map((r) => [r.kind, r.lineNo])).toEqual([
      ['table', 1],
      ['row', 2],
      ['invalid', 4],
      ['invalid', 5],
      ['invalid', 6],
      ['invalid', 7],
    ]);
    expect(records[1]).toMatchObject({ table: 'jf_users', data: { Id: 'x' } });
    expect(records[2]).toMatchObject({ reason: expect.stringContaining('JSON invalide') });
  });

  it('calcule une empreinte stable du fichier', async () => {
    const a = file('a.jsonl', 'contenu');
    const b = file('b.jsonl', 'contenu');
    const c = file('c.jsonl', 'autre');
    expect(await fileSha256(a)).toBe(await fileSha256(b));
    expect(await fileSha256(a)).not.toBe(await fileSha256(c));
    expect(await fileSha256(a)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('tronque les extraits trop longs', () => {
    expect(excerpt('court')).toBe('court');
    expect(excerpt('x'.repeat(400))).toHaveLength(301);
  });
});

describe('schémas des lignes Jellystat', () => {
  const playback = {
    Id: 'abc',
    UserId: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',
    NowPlayingItemId: 'b'.repeat(32),
    PlaybackDuration: '120',
    ActivityDateInserted: '2026-01-10T21:00:00.000Z',
  };

  it('normalise les identifiants Jellyfin et convertit les entiers sérialisés en texte', () => {
    const parsed = playbackSchema.parse(playback);
    expect(parsed.UserId).toBe('a'.repeat(32));
    expect(parsed.PlaybackDuration).toBe(120);
    expect(parsed.ActivityDateInserted).toEqual(new Date('2026-01-10T21:00:00.000Z'));
  });

  it('refuse une durée négative, un identifiant invalide ou une date illisible', () => {
    expect(playbackSchema.safeParse({ ...playback, PlaybackDuration: '-5' }).success).toBe(false);
    expect(playbackSchema.safeParse({ ...playback, UserId: 'pas-un-id' }).success).toBe(false);
    expect(playbackSchema.safeParse({ ...playback, ActivityDateInserted: 'hier' }).success).toBe(false);
  });

  it('traite la date vide de .NET (année 0001) comme absente et conserve les champs inconnus', () => {
    const parsed = itemSchema.parse({ Id: 'c'.repeat(32), Name: 'Film', Type: 'Movie', PremiereDate: '0001-01-01T00:00:00.000Z', Inconnu: 1 });
    expect(parsed.PremiereDate).toBeNull();
    expect(parsed).toMatchObject({ Inconnu: 1 });
  });
});
