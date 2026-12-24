import { randomUUID } from 'node:crypto';
import type { ActivityEntry, MediaServerClient, MediaServerUserItemData } from '../../integrations/media-server.js';
import type { Logger } from '../../lib/logger.js';
import type { CatalogStubRepository } from '../../repositories/catalog-stub.repository.js';
import type { KnownDevice, PlaybackSessionRepository } from '../../repositories/playback-session.repository.js';
import type { SyncRepository } from '../../repositories/sync.repository.js';
import type { EventStore } from '../events/event-store.js';
import { PLACEHOLDER_NAMES } from '../../lib/placeholder-names.js';

/**
 * Rattrapage des lectures non observées en direct (backend arrêté, coupure pendant une lecture
 * courte), à partir du journal d'activité de Jellyfin (entrées VideoPlayback / VideoPlaybackStopped).
 *
 * - Chaque démarrage est associé à l'arrêt suivant du même utilisateur sur le même média.
 * - Si une session suivie en direct couvre déjà cette lecture, rien n'est créé : le démarrage est
 *   rattaché à la session couvrante dont le début est le plus proche, l'arrêt à celle dont la fin
 *   est la plus proche (`findCovering`).
 * - Sinon, une session ESTIMÉE est créée (`source = activity_log`, `is_estimated = 1`) : le journal
 *   ne donne ni la position, ni les pauses ; la durée est celle entre démarrage et arrêt.
 * - Appareil : le journal ne le cite que dans sa phrase (« … sur Firefox », dans la langue du
 *   serveur) ; il est retrouvé parmi les appareils déjà connus de l'utilisateur (`deviceFromActivity`).
 * - Position : demandée à Jellyfin (état de lecture de l'utilisateur, `positionsFromUserData`) ; elle
 *   n'est retenue que si cet état date bien de cette lecture. Elle permet la reprise par position.
 * - Les entrées sont conservées comme événements bruts (clé de déduplication `activity:<Id>`) :
 *   une nouvelle exécution sur la même période ne crée rien de plus.
 * - Pas de rattrapage du passé au premier lancement : l'historique antérieur relève de l'import
 *   Jellystat (phase 9), pour éviter tout double comptage.
 */

export const ACTIVITY_CURSOR_KEY = 'activity_reconcile.cursor';
const START_TYPE = 'VideoPlayback';
const STOP_TYPE = 'VideoPlaybackStopped';
const MAX_PLAYBACK_MS = 24 * 3_600_000;
/** Recouvrement entre deux exécutions (entrées arrivées tardivement). */
const OVERLAP_MS = 5 * 60_000;
/**
 * Tolérance pour considérer qu'une session suivie en direct couvre la lecture : l'écart d'horloge
 * entre le journal de Jellyfin et nos événements (moins d'une seconde observée). Plus large, elle
 * rattachait à tort une reprise faite peu après l'arrêt (23 s, essai du 27/11/2026) à la lecture
 * précédente au lieu de la rattraper.
 */
const COVER_TOLERANCE_MS = 15_000;
/** Tolérance sur la date de dernière lecture de Jellyfin (notée au démarrage ou à l'arrêt). */
const USER_DATA_TOLERANCE_MS = 2 * 60_000;

/** Ticks Jellyfin par milliseconde. */
const TICKS_PER_MS = 10_000;
/**
 * Sous ce pourcentage, Jellyfin ne garde pas la position (`MinResumePct`, 5 % par défaut) : une
 * position à 0 après une lecture plus longue signifie donc qu'elle est allée jusqu'au bout.
 */
const JELLYFIN_MIN_RESUME = 0.05;

export interface RecoveredPositions {
  start: number;
  end: number;
}

/**
 * Positions de départ et de fin d'une lecture rattrapée, d'après l'état de lecture de Jellyfin
 * (fonction pure). `null` si l'état ne date pas de cette lecture (média relu depuis, ou jamais
 * enregistré) ou ne permet rien conclure.
 * - Position de reprise > 0 : la lecture s'est arrêtée là.
 * - Position à 0 et média vu, après plus de 5 % de temps joué : la lecture est allée au bout
 *   (Jellyfin remet la position à 0 au-delà de `MaxResumePct`).
 * - Départ : fin − temps joué. Le journal ne donne pas les pauses : le départ peut être un peu
 *   trop tôt (la reprise par position tolère ±10 min).
 */
export function positionsFromUserData(
  data: MediaServerUserItemData | null,
  pair: ActivityPair,
  runtimeTicks: number | null,
): RecoveredPositions | null {
  if (!data?.lastPlayedDate) return null;
  const last = data.lastPlayedDate.getTime();
  if (last < pair.start.date.getTime() - USER_DATA_TOLERANCE_MS || last > pair.stop.date.getTime() + USER_DATA_TOLERANCE_MS) return null;
  const playedTicks = (pair.stop.date.getTime() - pair.start.date.getTime()) * TICKS_PER_MS;
  let end: number;
  if (data.playbackPositionTicks > 0) {
    end = data.playbackPositionTicks;
  } else if (data.played && runtimeTicks !== null && runtimeTicks > 0 && playedTicks > runtimeTicks * JELLYFIN_MIN_RESUME) {
    end = runtimeTicks;
  } else {
    return null;
  }
  return { start: Math.max(0, end - playedTicks), end };
}

/**
 * Appareil cité à la fin de la phrase du journal (« Alice est en train de lire X sur Firefox »),
 * parmi les appareils déjà connus de l'utilisateur (fonction pure). La comparaison porte sur la fin
 * de la phrase, sans découper au mot « sur » : elle ne dépend pas de la langue du serveur. Le nom le
 * plus long l'emporte (« Firefox » contre « Mozilla Firefox »), puis le plus récemment utilisé
 * (ordre de `devices`). `null` si aucun ne correspond (appareil jamais vu en direct).
 */
export function deviceFromActivity(text: string, devices: readonly KnownDevice[]): KnownDevice | null {
  const sentence = text.trim();
  let found: KnownDevice | null = null;
  for (const device of devices) {
    const name = device.name.trim();
    if (name === '' || !sentence.endsWith(` ${name}`)) continue;
    if (!found || name.length > found.name.trim().length) found = device;
  }
  return found;
}

export interface ActivityPair {
  start: ActivityEntry;
  stop: ActivityEntry;
}

/** Associe démarrages et arrêts (fonction pure). Les démarrages sans arrêt sont renvoyés à part. */
export function pairPlaybackEntries(entries: readonly ActivityEntry[]): { pairs: ActivityPair[]; unmatchedStarts: ActivityEntry[] } {
  const sorted = [...entries]
    .filter((e) => (e.type === START_TYPE || e.type === STOP_TYPE) && e.userId && e.itemId)
    .sort((a, b) => a.date.getTime() - b.date.getTime() || a.id - b.id);
  const usedStops = new Set<number>();
  const pairs: ActivityPair[] = [];
  const unmatchedStarts: ActivityEntry[] = [];

  sorted.forEach((start, index) => {
    if (start.type !== START_TYPE) return;
    const stop = sorted
      .slice(index + 1)
      .find(
        (candidate) =>
          candidate.type === STOP_TYPE &&
          !usedStops.has(candidate.id) &&
          candidate.userId === start.userId &&
          candidate.itemId === start.itemId &&
          candidate.date.getTime() - start.date.getTime() <= MAX_PLAYBACK_MS,
      );
    if (stop) {
      usedStops.add(stop.id);
      pairs.push({ start, stop });
    } else {
      unmatchedStarts.push(start);
    }
  });
  return { pairs, unmatchedStarts };
}

export interface ReconcileStats {
  initialized: boolean;
  entries: number;
  pairs: number;
  alreadyCovered: number;
  alreadyProcessed: number;
  sessionsCreated: number;
  pendingStarts: number;
  cursor: string;
}

export interface ActivityReconcilerDeps {
  sync: SyncRepository;
  sessions: PlaybackSessionRepository;
  catalog: CatalogStubRepository;
  eventStore: Pick<EventStore, 'record'>;
  logger: Logger;
  now?: () => Date;
  pageSize?: number;
}

export class ActivityReconciler {
  private readonly now: () => Date;

  constructor(private readonly deps: ActivityReconcilerDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  async run(client: MediaServerClient): Promise<ReconcileStats> {
    const now = this.now();
    const stored = await this.deps.sync.getState(ACTIVITY_CURSOR_KEY);
    if (typeof stored !== 'string') {
      await this.deps.sync.setState(ACTIVITY_CURSOR_KEY, now.toISOString());
      return { initialized: true, entries: 0, pairs: 0, alreadyCovered: 0, alreadyProcessed: 0, sessionsCreated: 0, pendingStarts: 0, cursor: now.toISOString() };
    }

    const cursor = new Date(stored);
    const entries = await this.fetchSince(client, new Date(cursor.getTime() - OVERLAP_MS));
    const { pairs, unmatchedStarts } = pairPlaybackEntries(entries);
    const stats: ReconcileStats = {
      initialized: false,
      entries: entries.length,
      pairs: pairs.length,
      alreadyCovered: 0,
      alreadyProcessed: 0,
      sessionsCreated: 0,
      pendingStarts: 0,
      cursor: stored,
    };

    for (const pair of pairs) {
      const outcome = await this.reconcile(client, pair);
      if (outcome === 'covered') stats.alreadyCovered += 1;
      else if (outcome === 'processed') stats.alreadyProcessed += 1;
      else stats.sessionsCreated += 1;
    }

    // Le curseur avance jusqu'à la dernière entrée lue, sauf s'il reste une lecture commencée
    // récemment sans arrêt connu : elle sera réexaminée à la prochaine exécution.
    const recentPending = unmatchedStarts.filter((s) => now.getTime() - s.date.getTime() < MAX_PLAYBACK_MS);
    stats.pendingStarts = recentPending.length;
    const latest = entries.reduce((max, e) => (e.date > max ? e.date : max), cursor);
    const earliestPending = recentPending.reduce<Date | null>((min, s) => (!min || s.date < min ? s.date : min), null);
    const next = earliestPending && earliestPending < latest ? earliestPending : latest;
    stats.cursor = next.toISOString();
    await this.deps.sync.setState(ACTIVITY_CURSOR_KEY, stats.cursor);
    this.deps.logger.info({ stats }, 'activity log catch-up finished');
    return stats;
  }

  private async fetchSince(client: MediaServerClient, minDate: Date): Promise<ActivityEntry[]> {
    const limit = this.deps.pageSize ?? 200;
    const entries: ActivityEntry[] = [];
    for (let startIndex = 0; ; startIndex += limit) {
      const page = await client.getActivityLog({ minDate, startIndex, limit });
      entries.push(...page.entries);
      if (page.entries.length === 0 || startIndex + limit >= page.totalRecordCount) break;
    }
    return entries;
  }

  /** État de lecture Jellyfin ; une erreur ne bloque pas le rattrapage (session sans position). */
  private async userItemData(client: MediaServerClient, userId: string, itemId: string): Promise<MediaServerUserItemData | null> {
    try {
      return await client.getUserItemData(userId, itemId);
    } catch (error) {
      this.deps.logger.warn({ err: error, userId, itemId }, 'unreadable Jellyfin play state: caught-up play without a position');
      return null;
    }
  }

  private async reconcile(client: MediaServerClient, pair: ActivityPair): Promise<'covered' | 'processed' | 'created'> {
    const userId = pair.start.userId ?? '';
    const itemId = pair.start.itemId ?? '';
    const record = (entry: ActivityEntry, type: 'start' | 'stop') =>
      this.deps.eventStore.record({
        type,
        source: 'activity_log',
        occurredAt: entry.date,
        userId,
        itemId,
        payload: entry.raw,
        dedupKey: `activity:${entry.id}`,
      });

    const start = await record(pair.start, 'start');
    const stop = await record(pair.stop, 'stop');
    if (start.status !== 'inserted') return 'processed';

    // Démarrage et arrêt vont chacun à la session couvrante la plus proche (lectures enchaînées,
    // ou lecture vue en plusieurs morceaux par le suivi en direct).
    const covering = await this.deps.sessions.findCovering(userId, itemId, pair.start.date, pair.stop.date, COVER_TOLERANCE_MS);
    if (covering !== null) {
      await this.deps.sessions.linkEvent(start.id, covering.atStart);
      if (stop.status === 'inserted') await this.deps.sessions.linkEvent(stop.id, covering.atEnd);
      return 'covered';
    }

    const now = this.now();
    await this.deps.catalog.ensureUser({ id: userId, name: null }, now);
    const { libraryId } = await this.deps.catalog.ensureItem(
      {
        itemId,
        itemType: 'Other',
        name: PLACEHOLDER_NAMES.media,
        seriesId: null,
        seasonId: null,
        seriesName: null,
        seasonName: null,
        indexNumber: null,
        parentIndexNumber: null,
        productionYear: null,
        runtimeTicks: null,
      },
      now,
    );
    const item = await this.deps.catalog.itemContext(itemId);
    const runtimeTicks = item?.runtimeTicks ?? null;
    const positions = positionsFromUserData(await this.userItemData(client, userId, itemId), pair, runtimeTicks);
    const device = deviceFromActivity(pair.start.name, await this.deps.sessions.knownDevices(userId));
    const sessionId = await this.deps.sessions.insert({
      uid: randomUUID(),
      source: 'activity_log',
      user_id: userId,
      item_id: itemId,
      series_id: item?.seriesId ?? null,
      season_id: item?.seasonId ?? null,
      library_id: libraryId,
      device_id: device?.id ?? null,
      client: device?.client ?? null,
      started_at: pair.start.date,
      ended_at: pair.stop.date,
      last_event_at: pair.stop.date,
      state: 'ended',
      end_reason: 'stopped',
      play_duration_ms: pair.stop.date.getTime() - pair.start.date.getTime(),
      runtime_ticks: runtimeTicks,
      start_position_ticks: positions?.start ?? null,
      end_position_ticks: positions?.end ?? null,
      max_position_ticks: positions?.end ?? null,
      is_estimated: 1,
    });
    await this.deps.sessions.linkEvent(start.id, sessionId);
    if (stop.status === 'inserted') await this.deps.sessions.linkEvent(stop.id, sessionId);
    return 'created';
  }
}
