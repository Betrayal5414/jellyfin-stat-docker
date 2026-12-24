import type { LiveSessionDto, LiveSessionsResponse } from '@contracts';
import { z } from 'zod';
import type { RealtimeStatus } from '../../ingestion/realtime-service.js';
import type { TrackedPlayback } from '../../ingestion/session-diff.js';
import type { OpenSession } from '../sessions/session-accounting.js';
import { parseTranscoding } from '../sessions/transcoding.js';

/**
 * Lectures en cours (`GET /live/sessions`) : dernier état reçu de Jellyfin par le suivi en temps réel
 * (WebSocket toutes les 1,5 s, ou polling), complété par la session enregistrée (début, temps joué).
 * Aucune requête en base : la réponse reste immédiate même interrogée toutes les 3 s (décision D3).
 * L'adresse IP du lecteur n'est pas exposée.
 */

export interface LiveSource {
  getStatus(): RealtimeStatus;
  getPlaybacks(): TrackedPlayback[];
}

export interface OpenSessionLookup {
  getOpen(jellyfinSessionId: string): OpenSession | undefined;
}

const nullableString = z.string().nullish();
const nullableNumber = z.number().nullish();

/** Champs utiles d'une session Jellyfin (SessionInfoDto), lus avec tolérance : un champ absent vaut null. */
const rawSessionSchema = z.object({
  UserPrimaryImageTag: nullableString,
  NowPlayingItem: z
    .object({
      ImageTags: z.record(z.string(), z.string()).nullish(),
      ImageBlurHashes: z.record(z.string(), z.record(z.string(), z.string())).nullish(),
      SeriesPrimaryImageTag: nullableString,
      MediaStreams: z.array(z.unknown()).nullish(),
    })
    .nullish(),
  PlayState: z.object({ AudioStreamIndex: nullableNumber, SubtitleStreamIndex: nullableNumber }).nullish(),
});

const streamSchema = z.object({
  Type: nullableString,
  Index: nullableNumber,
  DisplayTitle: nullableString,
  IsDefault: z.boolean().nullish(),
});
type MediaStream = z.infer<typeof streamSchema>;

const orNull = <T>(value: T | null | undefined): T | null => value ?? null;

function parseStreams(raw: unknown[] | null | undefined): MediaStream[] {
  return (raw ?? []).flatMap((entry) => {
    const parsed = streamSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Piste lue : celle de l'index choisi, sinon la piste par défaut, sinon la première (vidéo et audio). */
function selectedStream(streams: MediaStream[], type: string, index: number | null | undefined, fallback: boolean): string | null {
  const ofType = streams.filter((stream) => stream.Type === type);
  if (index !== null && index !== undefined && index >= 0) {
    const chosen = ofType.find((stream) => stream.Index === index);
    if (chosen) return orNull(chosen.DisplayTitle);
  }
  if (!fallback) return null;
  return orNull((ofType.find((stream) => stream.IsDefault) ?? ofType[0])?.DisplayTitle);
}

/** Temps joué à l'instant : celui de la session, plus le temps écoulé depuis son dernier événement si elle joue. */
export function playedMs(open: OpenSession, now: Date): number {
  const running = open.state === 'active' ? Math.max(0, now.getTime() - open.lastEventAt.getTime()) : 0;
  return open.playDurationMs + running;
}

export function toLiveSession(tracked: TrackedPlayback, open: OpenSession | undefined, now: Date): LiveSessionDto | null {
  const { session } = tracked;
  const item = session.nowPlaying;
  if (!item) return null;
  const parsed = rawSessionSchema.safeParse(session.raw);
  const raw = parsed.success ? parsed.data : {};
  const images = raw.NowPlayingItem;
  const primaryTag = orNull(images?.ImageTags?.['Primary']);
  const seriesTag = orNull(images?.SeriesPrimaryImageTag);
  const blurhash = (tag: string | null) => (tag ? orNull(images?.ImageBlurHashes?.['Primary']?.[tag]) : null);
  const streams = parseStreams(images?.MediaStreams);
  // La session enregistrée ne vaut que pour le même média (un changement d'épisode en ouvre une autre).
  const current = open && open.itemId === tracked.itemId ? open : undefined;

  return {
    jellyfinSessionId: tracked.jellyfinSessionId,
    sessionId: current?.id ?? null,
    state: tracked.isPaused ? 'paused' : 'playing',
    user: { id: session.userId, name: session.userName, primaryImageTag: orNull(raw.UserPrimaryImageTag) },
    item: {
      id: item.itemId,
      name: item.name,
      type: item.itemType,
      indexNumber: item.indexNumber,
      parentIndexNumber: item.parentIndexNumber,
      productionYear: item.productionYear,
      runtimeTicks: item.runtimeTicks,
      primaryImageTag: primaryTag,
      primaryBlurhash: blurhash(primaryTag),
    },
    series: item.seriesId ? { id: item.seriesId, name: item.seriesName, primaryImageTag: seriesTag, primaryBlurhash: blurhash(seriesTag) } : null,
    device: { id: session.deviceId, name: session.deviceName, client: session.client, appVersion: session.applicationVersion },
    positionTicks: tracked.positionTicks,
    startedAt: current ? current.startedAt.toISOString() : null,
    playDurationMs: current ? playedMs(current, now) : null,
    playMethod: tracked.playMethod,
    streams: {
      video: selectedStream(streams, 'Video', null, true),
      audio: selectedStream(streams, 'Audio', raw.PlayState?.AudioStreamIndex, true),
      // Sans index choisi (ou -1), pas de sous-titres.
      subtitle: selectedStream(streams, 'Subtitle', raw.PlayState?.SubtitleStreamIndex, false),
    },
    transcoding: parseTranscoding(session.transcoding),
  };
}

export class LiveSessionsService {
  constructor(
    private readonly source: LiveSource,
    private readonly sessions: OpenSessionLookup,
    private readonly now: () => Date = () => new Date(),
  ) {}

  list(): LiveSessionsResponse {
    const status = this.source.getStatus();
    const now = this.now();
    const sessions = this.source
      .getPlaybacks()
      .map((tracked) => toLiveSession(tracked, this.sessions.getOpen(tracked.jellyfinSessionId), now))
      .filter((session): session is LiveSessionDto => session !== null)
      .sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? '') || a.jellyfinSessionId.localeCompare(b.jellyfinSessionId));
    return {
      realtime: {
        mode: status.mode,
        connected: status.connected,
        lastSnapshotAt: status.lastSnapshotAt ? status.lastSnapshotAt.toISOString() : null,
        detail: status.detail,
        ...(status.detailKey ? { detailKey: status.detailKey } : {}),
        ...(status.detailParams ? { detailParams: status.detailParams } : {}),
      },
      sessions,
    };
  }
}
