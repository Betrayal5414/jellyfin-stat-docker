import { describe, expect, it } from 'vitest';
import type { RealtimeStatus } from '../../../src/ingestion/realtime-service.js';
import type { TrackedPlayback } from '../../../src/ingestion/session-diff.js';
import type { MediaServerSession } from '../../../src/integrations/media-server.js';
import { LiveSessionsService, playedMs, toLiveSession } from '../../../src/services/live/live-sessions.js';
import { parseStoredTranscoding, parseTranscoding } from '../../../src/services/sessions/transcoding.js';
import type { OpenSession } from '../../../src/services/sessions/session-accounting.js';

const NOW = new Date('2026-11-24T20:10:00.000Z');
const EPISODE = 'e1'.padEnd(32, '0');
const SERIES = 'd1'.padEnd(32, '0');

/** Session au format Jellyfin 12.4 (champs relevés sur une vraie session, valeurs fictives). */
function rawSession(overrides: Record<string, unknown> = {}) {
  return {
    Id: 'jf-session-1',
    UserPrimaryImageTag: 'avatar-tag',
    RemoteEndPoint: '192.0.2.10',
    NowPlayingItem: {
      Id: EPISODE,
      ImageTags: { Primary: 'episode-tag' },
      SeriesPrimaryImageTag: 'series-tag',
      ImageBlurHashes: { Primary: { 'episode-tag': 'LEHV6nWB2yk8', 'series-tag': 'L6PZfSi_.AyE' } },
      MediaStreams: [
        { Type: 'Video', Index: 0, DisplayTitle: '1080p H264 SDR' },
        { Type: 'Audio', Index: 1, DisplayTitle: 'Anglais - AAC - Stéréo', IsDefault: true },
        { Type: 'Audio', Index: 2, DisplayTitle: 'Français - AC3 - 5.1' },
        { Type: 'Subtitle', Index: 3, DisplayTitle: 'Français - SUBRIP' },
        'piste illisible',
      ],
    },
    PlayState: { AudioStreamIndex: 2, SubtitleStreamIndex: -1 },
    ...overrides,
  };
}

function tracked(options: { paused?: boolean; raw?: unknown; transcoding?: unknown; itemId?: string } = {}): TrackedPlayback {
  const session: MediaServerSession = {
    id: 'jf-session-1',
    userId: 'b1'.padEnd(32, '0'),
    userName: 'Alice',
    client: 'Jellyfin Android TV',
    deviceId: 'appareil-salon',
    deviceName: 'Salon',
    applicationVersion: '0.19.7',
    remoteEndPoint: '192.0.2.10',
    lastActivityAt: NOW,
    lastPausedAt: null,
    nowPlaying: {
      itemId: options.itemId ?? EPISODE,
      itemType: 'Episode',
      name: 'Le froid',
      seriesId: SERIES,
      seasonId: null,
      seriesName: 'Severance',
      seasonName: 'Saison 1',
      indexNumber: 1,
      parentIndexNumber: 1,
      productionYear: 2022,
      runtimeTicks: 36_000_000_000,
    },
    playState: { positionTicks: 6_000_000_000, isPaused: options.paused ?? false, playMethod: 'Transcode' },
    transcoding: options.transcoding ?? null,
    raw: options.raw ?? rawSession(),
  };
  return {
    jellyfinSessionId: 'jf-session-1',
    itemId: options.itemId ?? EPISODE,
    userId: session.userId,
    deviceId: session.deviceId,
    isPaused: options.paused ?? false,
    playMethod: 'Transcode',
    streamSignature: '',
    positionTicks: 6_000_000_000,
    lastEventAtMs: NOW.getTime(),
    raw: session.raw,
    session,
  };
}

const open = (state: 'active' | 'paused'): OpenSession => ({
  id: 42,
  jellyfinSessionId: 'jf-session-1',
  itemId: EPISODE,
  startedAt: new Date('2026-11-24T20:00:00.000Z'),
  state,
  lastEventAt: new Date('2026-11-24T20:09:00.000Z'),
  playDurationMs: 8 * 60_000,
  pauseDurationMs: 0,
  startPositionTicks: 0,
  endPositionTicks: null,
  maxPositionTicks: null,
  playMethod: 'Transcode',
  hasGap: false,
});

describe('lectures en cours', () => {
  it('décrit la lecture : média, série, affiches, appareil, pistes lues, sans adresse IP', () => {
    const live = toLiveSession(tracked(), open('active'), NOW);
    expect(live).toMatchObject({
      jellyfinSessionId: 'jf-session-1',
      sessionId: 42,
      state: 'playing',
      user: { name: 'Alice', primaryImageTag: 'avatar-tag' },
      item: { id: EPISODE, name: 'Le froid', indexNumber: 1, parentIndexNumber: 1, runtimeTicks: 36_000_000_000, primaryImageTag: 'episode-tag', primaryBlurhash: 'LEHV6nWB2yk8' },
      series: { id: SERIES, name: 'Severance', primaryImageTag: 'series-tag', primaryBlurhash: 'L6PZfSi_.AyE' },
      device: { name: 'Salon', client: 'Jellyfin Android TV', appVersion: '0.19.7' },
      positionTicks: 6_000_000_000,
      startedAt: '2026-11-24T20:00:00.000Z',
      playMethod: 'Transcode',
      // Piste audio choisie (index 2), pas la piste par défaut ; sous-titres désactivés (-1).
      streams: { video: '1080p H264 SDR', audio: 'Français - AC3 - 5.1', subtitle: null },
      transcoding: null,
    });
    expect(JSON.stringify(live)).not.toContain('192.0.2.10');
  });

  it('prend la piste par défaut sans choix, et les sous-titres choisis', () => {
    const raw = rawSession({ PlayState: { SubtitleStreamIndex: 3 } });
    expect(toLiveSession(tracked({ raw }), undefined, NOW)?.streams).toEqual({ video: '1080p H264 SDR', audio: 'Anglais - AAC - Stéréo', subtitle: 'Français - SUBRIP' });
  });

  it('tolère une session sans détails (images, pistes) et sans session enregistrée', () => {
    const live = toLiveSession(tracked({ raw: { Id: 'x' }, paused: true }), undefined, NOW);
    expect(live).toMatchObject({ state: 'paused', sessionId: null, startedAt: null, playDurationMs: null, streams: { video: null, audio: null, subtitle: null } });
    expect(live?.item.primaryImageTag).toBeNull();
    expect(live?.series?.primaryImageTag).toBeNull();
  });

  it('ignore la session enregistrée d’un autre média (changement d’épisode)', () => {
    expect(toLiveSession(tracked({ itemId: 'e2'.padEnd(32, '0') }), open('active'), NOW)?.sessionId).toBeNull();
  });

  it('décode le transcodage au format Jellyfin', () => {
    const transcoding = {
      AudioCodec: 'aac', VideoCodec: 'h264', Container: 'ts', IsVideoDirect: false, IsAudioDirect: true, Bitrate: 3_619_539,
      Framerate: 2999, CompletionPercentage: 88, Width: 1920, Height: 1080, AudioChannels: 2, HardwareAccelerationType: 'vaapi',
      TranscodeReasons: ['VideoCodecNotSupported', 'ContainerNotSupported'],
    };
    expect(toLiveSession(tracked({ transcoding }), undefined, NOW)?.transcoding).toEqual({
      videoCodec: 'h264', audioCodec: 'aac', container: 'ts', bitrate: 3_619_539, width: 1920, height: 1080, audioChannels: 2,
      isVideoDirect: false, isAudioDirect: true, hardwareAcceleration: 'vaapi', reasons: ['VideoCodecNotSupported', 'ContainerNotSupported'],
    });
    expect(parseTranscoding({ Bitrate: 'beaucoup' })).toBeNull();
    expect(parseTranscoding(undefined)).toBeNull();
    // Détail enregistré en base (historique) : texte JSON.
    expect(parseStoredTranscoding(JSON.stringify(transcoding))?.reasons).toEqual(['VideoCodecNotSupported', 'ContainerNotSupported']);
    expect(parseStoredTranscoding('pas du JSON')).toBeNull();
    expect(parseStoredTranscoding(null)).toBeNull();
  });

  it('compte le temps joué jusqu’à maintenant, sans les pauses', () => {
    // 8 min enregistrées au dernier événement (20 h 09), plus 1 min écoulée depuis.
    expect(playedMs(open('active'), NOW)).toBe(9 * 60_000);
    expect(playedMs(open('paused'), NOW)).toBe(8 * 60_000);
  });

  it('liste les lectures, la plus récente d’abord, avec l’état du suivi', () => {
    const status: RealtimeStatus = { mode: 'websocket', connected: true, activePlaybacks: 2, lastSnapshotAt: NOW, lastError: null, websocketFailures: 0, detail: null };
    const older = tracked();
    const newer = { ...tracked(), jellyfinSessionId: 'jf-session-2' };
    const service = new LiveSessionsService(
      { getStatus: () => status, getPlaybacks: () => [older, newer] },
      { getOpen: (id) => (id === 'jf-session-2' ? { ...open('active'), jellyfinSessionId: id, startedAt: new Date('2026-11-24T20:05:00Z') } : open('active')) },
      () => NOW,
    );
    const response = service.list();
    expect(response.realtime).toEqual({ mode: 'websocket', connected: true, lastSnapshotAt: NOW.toISOString(), detail: null });
    expect(response.sessions.map((session) => session.jellyfinSessionId)).toEqual(['jf-session-2', 'jf-session-1']);
  });
});
