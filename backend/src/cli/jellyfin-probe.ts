import { loadConfig } from '../config/env.js';
import { createDatabase } from '../db/database.js';
import { createJellyfinClient } from '../integrations/media-server-factory.js';
import type { MediaServerItem } from '../integrations/media-server.js';
import { capabilitiesFor } from '../integrations/jellyfin/version.js';
import { SettingsRepository } from '../repositories/settings.repository.js';
import { JellyfinConnectionService } from '../services/settings/jellyfin-connection.js';
import { runCli } from './support.js';

/**
 * Diagnostic de la connexion Jellyfin : appelle chaque endpoint utilisé par le backend et vérifie
 * que les réponses réelles sont bien comprises. N'affiche QUE des compteurs et des taux de présence
 * de champs : aucun nom, titre, chemin ni identifiant. Le résultat peut donc être partagé.
 */

const percent = (count: number, total: number) => (total === 0 ? '-' : `${Math.round((count / total) * 100)} %`);

function fieldCoverage(items: MediaServerItem[]): Record<string, string> {
  const checks: Record<string, (item: MediaServerItem) => boolean> = {
    runtimeTicks: (i) => i.runtimeTicks !== null,
    dateCreated: (i) => i.dateCreated !== null,
    premiereDate: (i) => i.premiereDate !== null,
    productionYear: (i) => i.productionYear !== null,
    genres: (i) => i.genres.length > 0,
    'image Primary': (i) => Boolean(i.imageTags['Primary']),
    blurhash: (i) => i.primaryBlurhash !== null,
    parentId: (i) => i.parentId !== null,
    'file (size)': (i) => i.file?.sizeBytes != null,
    'file (streams)': (i) => (i.file?.mediaStreams.length ?? 0) > 0,
  };
  return Object.fromEntries(Object.entries(checks).map(([name, check]) => [name, percent(items.filter(check).length, items.length)]));
}

await runCli(async () => {
  const config = loadConfig();
  const db = createDatabase(config.db);
  try {
    const connection = await new JellyfinConnectionService(new SettingsRepository(db), config.security.secretKey).getConnection();
    console.log('Configuration used: the one saved in the application (Settings → Jellyfin)\n');
    const client = createJellyfinClient(connection);

    const info = await client.getServerInfo();
    const caps = capabilitiesFor(info.version);
    console.log(`✔ Server: version ${info.version} (supported: ${caps.supported ? 'yes' : 'NO'}, sessions WebSocket: ${caps.sessionsWebSocket ? 'yes' : 'no'})`);

    const users = await client.getUsers();
    console.log(`✔ Users: ${users.length}, of which ${users.filter((u) => u.isAdministrator).length} administrator(s), ${users.filter((u) => u.isDisabled).length} disabled`);

    const libraries = await client.getLibraries();
    const byType = new Map<string, number>();
    for (const library of libraries) byType.set(library.collectionType ?? '(none)', (byType.get(library.collectionType ?? '(none)') ?? 0) + 1);
    console.log(`✔ Libraries: ${libraries.length} (${[...byType].map(([t, n]) => `${t} × ${n}`).join(', ')})`);

    for (const type of ['movies', 'tvshows']) {
      const library = libraries.find((l) => l.collectionType === type);
      if (!library) continue;
      const counts: string[] = [];
      for (const kind of ['Series', 'Season', 'Episode', 'Movie'] as const) {
        const total = (await client.getItems({ libraryId: library.id, types: [kind], startIndex: 0, limit: 1 })).totalRecordCount;
        if (total > 0) counts.push(`${kind} × ${total}`);
      }
      console.log(`✔ Library “${type}”: ${counts.join(', ') || 'empty'}`);
      const page = await client.getItems({ libraryId: library.id, startIndex: 0, limit: 50 });
      const types = new Map<string, number>();
      for (const item of page.items) types.set(item.type, (types.get(item.type) ?? 0) + 1);
      console.log(`✔ Media of a “${type}” library: ${page.totalRecordCount} in total; sample of ${page.items.length} (${[...types].map(([t, n]) => `${t} × ${n}`).join(', ')})`);
      const episodes = page.items.filter((i) => i.type === 'Episode');
      if (episodes.length > 0) {
        console.log(`    episodes with show and season: ${percent(episodes.filter((e) => e.seriesId && e.seasonId).length, episodes.length)}`);
      }
      for (const [field, value] of Object.entries(fieldCoverage(page.items))) console.log(`    ${field.padEnd(18)} ${value}`);
    }

    const sessions = await client.getSessions();
    const playing = sessions.filter((s) => s.nowPlaying);
    console.log(`✔ Sessions: ${sessions.length} open, ${playing.length} playing`);
    if (playing.length > 0) {
      console.log(`    known position: ${percent(playing.filter((s) => s.playState?.positionTicks != null).length, playing.length)}, known method: ${percent(playing.filter((s) => s.playState?.playMethod).length, playing.length)}, known media duration: ${percent(playing.filter((s) => s.nowPlaying?.runtimeTicks).length, playing.length)}`);
    }
    console.log('\nDiagnosis finished: all Jellyfin responses were understood.');
  } finally {
    await db.destroy();
  }
});
