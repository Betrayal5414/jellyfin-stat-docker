import type {
  ActivityPage,
  ItemsPage,
  ItemsQuery,
  MediaImage,
  MediaServerClient,
  MediaServerInfo,
  MediaServerItem,
  MediaServerLibrary,
  MediaServerSession,
  MediaServerUser,
  MediaServerUserItemData,
} from '../media-server.js';
import { demoCatalog, demoId, demoInt } from './demo-catalog.js';

/**
 * Source de données de démonstration : implémente le même contrat que le client Jellyfin.
 * Les sessions « en cours » sont calculées à partir de l'heure : deux appels successifs montrent
 * une lecture qui progresse, se met en pause, reprend puis s'arrête, comme sur un vrai serveur.
 */

const MINUTE_MS = 60_000;
const TICKS_PER_MS = 10_000;
/** Chaque spectateur simulé démarre au plus une lecture par fenêtre. */
const WINDOW_MS = 45 * MINUTE_MS;
const VIEWERS = 3;
const DEVICES = [
  { client: 'Jellyfin Web', device: 'Firefox', version: '10.11.0' },
  { client: 'Jellyfin Android TV', device: 'Salon', version: '0.19.7' },
  { client: 'Jellyfin iOS', device: 'iPhone', version: '1.6.0' },
  { client: 'Infuse', device: 'Apple TV', version: '8.1' },
];

export class DemoClient implements MediaServerClient {
  constructor(private readonly now: () => Date = () => new Date()) {}

  async getServerInfo(): Promise<MediaServerInfo> {
    return { serverId: demoId('server'), serverName: 'Serveur de démonstration', version: '12.4.0', productName: 'Jellyfin Server (démo)' };
  }

  async getUsers(): Promise<MediaServerUser[]> {
    return demoCatalog().users;
  }

  async getLibraries(): Promise<MediaServerLibrary[]> {
    return demoCatalog().libraries;
  }

  async getItems(query: ItemsQuery): Promise<ItemsPage> {
    const all = demoCatalog().itemsByLibrary.get(query.libraryId) ?? [];
    const filtered = all.filter(
      (item) =>
        (!query.types || query.types.includes(item.type)) &&
        (!query.minDateLastSaved || (item.dateCreated?.getTime() ?? 0) >= query.minDateLastSaved.getTime()),
    );
    return {
      items: filtered.slice(query.startIndex, query.startIndex + query.limit),
      totalRecordCount: filtered.length,
      startIndex: query.startIndex,
    };
  }

  /** Pas d'images en démonstration : l'interface affiche une image de repli. */
  async getImage(): Promise<MediaImage | null> {
    return null;
  }

  /** Pas de journal d'activité en démonstration : les lectures simulées sont toutes suivies en direct. */
  async getActivityLog(): Promise<ActivityPage> {
    return { entries: [], totalRecordCount: 0 };
  }

  /** Pas de rattrapage en démonstration : aucun état de lecture à fournir. */
  async getUserItemData(): Promise<MediaServerUserItemData | null> {
    return null;
  }

  async getSessions(): Promise<MediaServerSession[]> {
    const nowMs = this.now().getTime();
    const sessions: MediaServerSession[] = [];
    for (let viewer = 0; viewer < VIEWERS; viewer += 1) {
      // La lecture peut avoir commencé dans la fenêtre courante ou dans la précédente.
      const offset = viewer * 15 * MINUTE_MS;
      const window = Math.floor((nowMs + offset) / WINDOW_MS);
      for (const w of [window - 1, window]) {
        const session = this.sessionFor(viewer, w, offset, nowMs);
        if (session) {
          sessions.push(session);
          break;
        }
      }
    }
    // Une session ouverte sans lecture, comme Jellyfin en affiche toujours.
    sessions.push(this.idleSession());
    return sessions;
  }

  private sessionFor(viewer: number, window: number, offset: number, nowMs: number): MediaServerSession | null {
    if (demoInt(4, 'plays', viewer, window) === 0) return null; // pas de lecture dans cette fenêtre

    const { users, playable } = demoCatalog();
    const item: MediaServerItem | undefined = playable[demoInt(playable.length, 'item', viewer, window)];
    const user = users[(viewer + window) % users.length];
    if (!item || !user || !item.runtimeTicks) return null;

    const startMs = window * WINDOW_MS - offset + demoInt(10, 'start', viewer, window) * MINUTE_MS;
    const runtimeMs = item.runtimeTicks / TICKS_PER_MS;
    const watchMs = Math.min(runtimeMs, (20 + demoInt(25, 'watch', viewer, window)) * MINUTE_MS);
    const hasPause = demoInt(3, 'pause', viewer, window) === 0;
    const pauseStartMs = startMs + 5 * MINUTE_MS;
    const pauseMs = hasPause ? 2 * MINUTE_MS : 0;
    const endMs = startMs + watchMs + pauseMs;
    if (nowMs < startMs || nowMs >= endMs) return null;

    const isPaused = hasPause && nowMs >= pauseStartMs && nowMs < pauseStartMs + pauseMs;
    const pausedSoFar = hasPause ? Math.min(Math.max(nowMs - pauseStartMs, 0), pauseMs) : 0;
    const startPositionMs = demoInt(3, 'resume', viewer, window) === 0 ? Math.min(10 * MINUTE_MS, runtimeMs / 4) : 0;
    const positionMs = Math.min(runtimeMs, startPositionMs + (nowMs - startMs) - pausedSoFar);
    const device = DEVICES[demoInt(DEVICES.length, 'device', user.id)] ?? DEVICES[0];
    const playMethod = demoInt(4, 'method', viewer, window) === 0 ? 'Transcode' : 'DirectPlay';
    const sessionId = demoId('session', viewer, window);

    const session: MediaServerSession = {
      id: sessionId,
      userId: user.id,
      userName: user.name,
      client: device?.client ?? null,
      deviceId: demoId('device', user.id),
      deviceName: device?.device ?? null,
      applicationVersion: device?.version ?? null,
      remoteEndPoint: '192.0.2.10',
      lastActivityAt: new Date(nowMs),
      lastPausedAt: isPaused ? new Date(pauseStartMs) : null,
      nowPlaying: {
        itemId: item.id,
        itemType: item.type,
        name: item.name,
        seriesId: item.seriesId,
        seasonId: item.seasonId,
        seriesName: item.seriesName,
        seasonName: item.seasonName,
        indexNumber: item.indexNumber,
        parentIndexNumber: item.parentIndexNumber,
        productionYear: item.productionYear,
        runtimeTicks: item.runtimeTicks,
      },
      playState: { positionTicks: Math.round(positionMs * TICKS_PER_MS), isPaused, playMethod },
      transcoding: playMethod === 'Transcode' ? { VideoCodec: 'h264', AudioCodec: 'aac', IsVideoDirect: false } : null,
      raw: null,
    };
    session.raw = { source: 'demo', ...session, raw: undefined };
    return session;
  }

  private idleSession(): MediaServerSession {
    const { users } = demoCatalog();
    const user = users[1];
    return {
      id: demoId('session', 'idle'),
      userId: user?.id ?? null,
      userName: user?.name ?? null,
      client: 'Jellyfin Web',
      deviceId: demoId('device', 'idle'),
      deviceName: 'Chrome',
      applicationVersion: '10.11.0',
      remoteEndPoint: '192.0.2.20',
      lastActivityAt: this.now(),
      lastPausedAt: null,
      nowPlaying: null,
      playState: null,
      transcoding: null,
      raw: { source: 'demo', idle: true },
    };
  }
}
