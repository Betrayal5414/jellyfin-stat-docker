import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '../../../src/integrations/media-server.js';
import { deviceFromActivity, pairPlaybackEntries, positionsFromUserData } from '../../../src/services/sync/activity-reconcile.js';

const T0 = Date.UTC(2026, 10, 23, 20, 0, 0);
const U1 = 'u1'.padEnd(32, '0');
const U2 = 'u2'.padEnd(32, '0');
const ITEM = 'i1'.padEnd(32, '0');

let nextId = 1;
function entry(type: string, minutes: number, userId: string | null = U1, itemId: string | null = ITEM): ActivityEntry {
  return { id: nextId++, type, date: new Date(T0 + minutes * 60_000), userId, itemId, name: '', raw: {} };
}

describe('association démarrage / arrêt du journal d activité', () => {
  it('associe chaque démarrage à l arrêt suivant du même utilisateur sur le même média', () => {
    const start1 = entry('VideoPlayback', 0);
    const otherUser = entry('VideoPlayback', 1, U2);
    const stop1 = entry('VideoPlaybackStopped', 30);
    const stopOther = entry('VideoPlaybackStopped', 31, U2);
    const { pairs, unmatchedStarts } = pairPlaybackEntries([stopOther, stop1, otherUser, start1]);
    expect(pairs.map((p) => [p.start.id, p.stop.id])).toEqual([
      [start1.id, stop1.id],
      [otherUser.id, stopOther.id],
    ]);
    expect(unmatchedStarts).toEqual([]);
  });

  it('gère deux lectures successives du même média sans croiser les arrêts', () => {
    const a = entry('VideoPlayback', 0);
    const aStop = entry('VideoPlaybackStopped', 10);
    const b = entry('VideoPlayback', 20);
    const bStop = entry('VideoPlaybackStopped', 25);
    expect(pairPlaybackEntries([a, aStop, b, bStop]).pairs.map((p) => [p.start.id, p.stop.id])).toEqual([
      [a.id, aStop.id],
      [b.id, bStop.id],
    ]);
  });

  it('signale un démarrage sans arrêt (lecture en cours) et ignore les arrêts orphelins', () => {
    const stopAlone = entry('VideoPlaybackStopped', 0);
    const running = entry('VideoPlayback', 5);
    const { pairs, unmatchedStarts } = pairPlaybackEntries([stopAlone, running]);
    expect(pairs).toEqual([]);
    expect(unmatchedStarts.map((s) => s.id)).toEqual([running.id]);
  });

  it("ignore l'audio (hors périmètre), les autres entrées et celles sans utilisateur ou média", () => {
    const { pairs, unmatchedStarts } = pairPlaybackEntries([
      entry('AudioPlayback', 0),
      entry('AudioPlaybackStopped', 3),
      entry('UserSignedIn', 1),
      entry('VideoPlayback', 2, null),
      entry('VideoPlayback', 2, U1, null),
    ]);
    expect(pairs).toEqual([]);
    expect(unmatchedStarts).toEqual([]);
  });

  it("n'associe pas un arrêt plus de 24 h après le démarrage", () => {
    const start = entry('VideoPlayback', 0);
    const late = entry('VideoPlaybackStopped', 25 * 60);
    expect(pairPlaybackEntries([start, late])).toMatchObject({ pairs: [], unmatchedStarts: [{ id: start.id }] });
  });
});

describe('position d’une lecture rattrapée, d’après l’état de lecture de Jellyfin', () => {
  const TPM = 600_000_000; // ticks par minute
  const RUNTIME = 50 * TPM;
  // Lecture de 20 min : de 20 h 10 à 20 h 30.
  const pair = { start: entry('VideoPlayback', 10), stop: entry('VideoPlaybackStopped', 30) };
  const at = (minutes: number) => new Date(T0 + minutes * 60_000);

  it('position de reprise > 0 : fin à cette position, départ 20 min plus tôt', () => {
    expect(positionsFromUserData({ playbackPositionTicks: 35 * TPM, played: false, lastPlayedDate: at(30) }, pair, RUNTIME)).toEqual({ start: 15 * TPM, end: 35 * TPM });
    // Date enregistrée au démarrage plutôt qu'à l'arrêt : acceptée aussi (à 2 min près).
    expect(positionsFromUserData({ playbackPositionTicks: 35 * TPM, played: false, lastPlayedDate: at(8.5) }, pair, RUNTIME)).not.toBeNull();
    // Départ jamais négatif.
    expect(positionsFromUserData({ playbackPositionTicks: 5 * TPM, played: false, lastPlayedDate: at(30) }, pair, RUNTIME)).toEqual({ start: 0, end: 5 * TPM });
  });

  it('position à 0 et média vu après plus de 5 % joués : la lecture est allée au bout', () => {
    expect(positionsFromUserData({ playbackPositionTicks: 0, played: true, lastPlayedDate: at(30) }, pair, RUNTIME)).toEqual({ start: 30 * TPM, end: RUNTIME });
    // Durée du média inconnue : rien à conclure.
    expect(positionsFromUserData({ playbackPositionTicks: 0, played: true, lastPlayedDate: at(30) }, pair, null)).toBeNull();
  });

  it('rien si l’état ne date pas de cette lecture, ou ne dit rien', () => {
    // Relu plus tard, ou état plus ancien.
    expect(positionsFromUserData({ playbackPositionTicks: 35 * TPM, played: false, lastPlayedDate: at(45) }, pair, RUNTIME)).toBeNull();
    expect(positionsFromUserData({ playbackPositionTicks: 35 * TPM, played: false, lastPlayedDate: at(-60) }, pair, RUNTIME)).toBeNull();
    expect(positionsFromUserData({ playbackPositionTicks: 35 * TPM, played: false, lastPlayedDate: null }, pair, RUNTIME)).toBeNull();
    expect(positionsFromUserData(null, pair, RUNTIME)).toBeNull();
    // Position à 0 sans « vu » : arrêt sous 5 % (Jellyfin ne garde pas la position).
    expect(positionsFromUserData({ playbackPositionTicks: 0, played: false, lastPlayedDate: at(30) }, pair, RUNTIME)).toBeNull();
    // « Vu » d'une ancienne lecture, mais cette lecture trop courte (1 min sur 50 = 2 %) : pas une fin de média.
    const short = { start: entry('VideoPlayback', 10), stop: entry('VideoPlaybackStopped', 11) };
    expect(positionsFromUserData({ playbackPositionTicks: 0, played: true, lastPlayedDate: at(11) }, short, RUNTIME)).toBeNull();
  });
});

describe('appareil d’une lecture rattrapée, d’après la phrase du journal', () => {
  const firefox = { id: 'd1', name: 'Firefox', client: 'Jellyfin Web' };
  const mozilla = { id: 'd2', name: 'Mozilla Firefox', client: 'Jellyfin Web' };
  const salonRecent = { id: 'd3', name: 'Salon', client: 'Jellyfin for Android TV' };
  const salonOld = { id: 'd4', name: 'Salon', client: 'Kodi' };

  it('retrouve l’appareil quelle que soit la langue du serveur', () => {
    expect(deviceFromActivity('Alice est en train de lire Severance sur Firefox', [salonRecent, firefox])).toBe(firefox);
    expect(deviceFromActivity('Alice is playing Severance on Firefox', [salonRecent, firefox])).toBe(firefox);
  });

  it('préfère le nom le plus long, puis l’appareil le plus récemment utilisé', () => {
    expect(deviceFromActivity('Alice est en train de lire X sur Mozilla Firefox', [firefox, mozilla])).toBe(mozilla);
    expect(deviceFromActivity('Alice est en train de lire X sur Salon', [salonRecent, salonOld])).toBe(salonRecent);
  });

  it('rien si l’appareil n’a jamais été vu, ou si le nom n’est qu’une partie d’un mot', () => {
    expect(deviceFromActivity('Alice est en train de lire X sur Téléphone', [firefox, salonRecent])).toBeNull();
    expect(deviceFromActivity('Alice est en train de lire X sur MonFirefox', [firefox])).toBeNull();
    expect(deviceFromActivity('', [firefox])).toBeNull();
  });
});
