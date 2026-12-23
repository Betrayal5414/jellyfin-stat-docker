import { describe, expect, it } from 'vitest';
import { DemoClient } from '../../../src/integrations/demo/demo-client.js';

const MINUTE = 60_000;

async function allItems(client: DemoClient) {
  const items = [];
  for (const library of await client.getLibraries()) {
    let startIndex = 0;
    for (;;) {
      const page = await client.getItems({ libraryId: library.id, startIndex, limit: 25 });
      items.push(...page.items.map((item) => ({ ...item, libraryId: library.id })));
      startIndex += page.items.length;
      if (page.items.length === 0 || startIndex >= page.totalRecordCount) break;
    }
  }
  return items;
}

describe('DemoClient', () => {
  it('fournit un catalogue cohérent : chaque épisode appartient à une saison et une série existantes', async () => {
    const items = await allItems(new DemoClient());
    const ids = new Set(items.map((i) => i.id));
    expect(ids.size).toBe(items.length);
    expect(items.filter((i) => i.type === 'Movie').length).toBeGreaterThanOrEqual(20);

    const episodes = items.filter((i) => i.type === 'Episode');
    expect(episodes.length).toBeGreaterThan(30);
    for (const episode of episodes) {
      expect(ids.has(episode.seriesId ?? '')).toBe(true);
      expect(ids.has(episode.seasonId ?? '')).toBe(true);
      expect(episode.runtimeTicks).toBeGreaterThan(0);
    }
    for (const item of items) expect(item.id).toMatch(/^[0-9a-f]{32}$/);
  });

  it('est déterministe : deux clients donnent le même catalogue', async () => {
    expect(await allItems(new DemoClient())).toEqual(await allItems(new DemoClient()));
    expect(await new DemoClient().getUsers()).toEqual(await new DemoClient().getUsers());
  });

  it('pagine et filtre par date de modification', async () => {
    const client = new DemoClient();
    const [movies] = await client.getLibraries();
    const all = await client.getItems({ libraryId: movies?.id ?? '', startIndex: 0, limit: 1000 });
    const page = await client.getItems({ libraryId: movies?.id ?? '', startIndex: 5, limit: 10 });
    expect(page.items).toEqual(all.items.slice(5, 15));
    const recent = await client.getItems({ libraryId: movies?.id ?? '', startIndex: 0, limit: 1000, minDateLastSaved: new Date('2026-06-01T00:00:00Z') });
    expect(recent.totalRecordCount).toBeLessThan(all.totalRecordCount);
  });

  it('simule des lectures qui progressent dans le temps, toujours avec une session inactive', async () => {
    const start = Date.UTC(2026, 10, 23, 20, 0);
    let found = false;
    for (let minute = 0; minute < 6 * 60 && !found; minute += 1) {
      const t = start + minute * MINUTE;
      const before = await new DemoClient(() => new Date(t)).getSessions();
      expect(before.some((s) => s.nowPlaying === null)).toBe(true);
      const after = await new DemoClient(() => new Date(t + 30_000)).getSessions();
      for (const session of before.filter((s) => s.nowPlaying && !s.playState?.isPaused)) {
        const later = after.find((s) => s.id === session.id);
        if (later?.playState && !later.playState.isPaused && session.playState?.positionTicks != null) {
          expect(later.playState.positionTicks ?? 0).toBeGreaterThan(session.playState.positionTicks);
          expect(later.nowPlaying?.itemId).toBe(session.nowPlaying?.itemId);
          found = true;
        }
      }
    }
    expect(found).toBe(true);
  });

  it('simule aussi des pauses et des lectures transcodées', async () => {
    const start = Date.UTC(2026, 10, 23, 0, 0);
    const states = { paused: false, transcode: false };
    for (let minute = 0; minute < 48 * 60; minute += 1) {
      for (const s of await new DemoClient(() => new Date(start + minute * MINUTE)).getSessions()) {
        if (s.playState?.isPaused) states.paused = true;
        if (s.playState?.playMethod === 'Transcode') states.transcode = true;
      }
      if (states.paused && states.transcode) break;
    }
    expect(states).toEqual({ paused: true, transcode: true });
  });
});
