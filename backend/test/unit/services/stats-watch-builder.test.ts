import { describe, expect, it } from 'vitest';
import { DEFAULT_STATS_SETTINGS, type StatsSettings } from '../../../src/services/stats/stats-settings.js';
import { buildWatches, sessionCompletion, type StatsSession } from '../../../src/services/stats/watch-builder.js';

const MINUTE = 60_000;
/** Film de 2 h, en ticks (1 ms = 10 000 ticks). */
const RUNTIME = 2 * 60 * MINUTE * 10_000;
const T0 = new Date('2026-11-20T19:00:00Z');
const at = (minutes: number) => new Date(T0.getTime() + minutes * MINUTE);

let nextId = 1;
function session(overrides: Partial<StatsSession> & { start: number; minutes: number }): StatsSession {
  const { start, minutes, ...rest } = overrides;
  return {
    id: nextId++,
    userId: 'u1',
    itemId: 'm1',
    seriesId: null,
    libraryId: 'lib',
    mediaType: 'Movie',
    startedAt: at(start),
    endedAt: at(start + minutes),
    playDurationMs: minutes * MINUTE,
    startPositionTicks: null,
    maxPositionTicks: null,
    runtimeTicks: RUNTIME,
    isEstimated: false,
    ...rest,
  };
}

/** Position atteinte : `percent` % du film. */
const position = (percent: number) => Math.round((RUNTIME * percent) / 100);
const settings = (overrides: Partial<StatsSettings> = {}): StatsSettings => ({ ...DEFAULT_STATS_SETTINGS, ...overrides });

describe('règles statistiques : prise en compte et complétion', () => {
  it("une lecture de 3 s n'est pas retenue avec une durée minimale de 30 s", () => {
    const [watch] = buildWatches([session({ start: 0, minutes: 0.05, maxPositionTicks: position(0.04) })], settings());
    expect(watch).toMatchObject({ totalPlayMs: 3_000, isCounted: false, isCompleted: false });
    // Avec une durée minimale de 0 s, la même lecture est retenue.
    expect(buildWatches([session({ start: 0, minutes: 0.05 })], settings({ minPlaySeconds: 0 }))[0]?.isCounted).toBe(true);
  });

  it('la durée minimale est une borne incluse (30 s exactement = retenue)', () => {
    expect(buildWatches([session({ start: 0, minutes: 0.5 })], settings())[0]?.isCounted).toBe(true);
    expect(buildWatches([session({ start: 0, minutes: 0.5, playDurationMs: 29_999 })], settings())[0]?.isCounted).toBe(false);
  });

  it('un film vu à 92 % est terminé avec un seuil de 90 %, pas avec un seuil de 95 % (sans la règle du générique)', () => {
    const watched = session({ start: 0, minutes: 111, maxPositionTicks: position(92) });
    expect(buildWatches([watched], settings())[0]).toMatchObject({ maxCompletion: 0.92, completionEstimated: false, isCompleted: true });
    expect(buildWatches([watched], settings({ completionPercent: 95, completionRemainingMinutes: 0 }))[0]?.isCompleted).toBe(false);
    // Avec la règle du générique (10 min par défaut), 9 min 36 restantes suffisent.
    expect(buildWatches([watched], settings({ completionPercent: 95 }))[0]?.isCompleted).toBe(true);
    // Seuil atteint exactement : terminé.
    expect(buildWatches([watched], settings({ completionPercent: 92 }))[0]?.isCompleted).toBe(true);
  });

  describe('générique : temps restant', () => {
    /** Épisode de 28 min 48 s, en ticks. */
    const EPISODE = (28 * MINUTE + 48_000) * 10_000;
    const episode = (stopMinutes: number, runtime = EPISODE) =>
      session({ start: 0, minutes: stopMinutes, runtimeTicks: runtime, maxPositionTicks: stopMinutes * MINUTE * 10_000 });

    it('un épisode de 28 min 48 s arrêté à 23 min (79,9 %, 5 min 48 restantes) est terminé', () => {
      expect(buildWatches([episode(23)], settings())[0]).toMatchObject({ maxCompletion: 0.7986, isCompleted: true });
      // Règle désactivée (0 min) ou trop courte (5 min) : non terminé.
      expect(buildWatches([episode(23)], settings({ completionRemainingMinutes: 0 }))[0]?.isCompleted).toBe(false);
      expect(buildWatches([episode(23)], settings({ completionRemainingMinutes: 5 }))[0]?.isCompleted).toBe(false);
    });

    it('il faut avoir vu au moins 75 % : un épisode de 22 min arrêté à 16 min (73 %) ne l’est pas', () => {
      expect(buildWatches([episode(16, 22 * MINUTE * 10_000)], settings({ completionRemainingMinutes: 10 }))[0]?.isCompleted).toBe(false);
      expect(buildWatches([episode(16.5, 22 * MINUTE * 10_000)], settings({ completionRemainingMinutes: 10 }))[0]?.isCompleted).toBe(true);
    });

    it('un film de 2 h arrêté à 12 min de la fin (90 %) est terminé par le pourcentage, à 15 min (87,5 %) non', () => {
      expect(buildWatches([session({ start: 0, minutes: 108, maxPositionTicks: position(90) })], settings())[0]?.isCompleted).toBe(true);
      expect(buildWatches([session({ start: 0, minutes: 105, maxPositionTicks: position(87.5) })], settings())[0]?.isCompleted).toBe(false);
    });

    it('un visionnage terminé par le temps restant n’absorbe pas la lecture suivante', () => {
      const first = episode(23);
      const again = session({ start: 30, minutes: 20, runtimeTicks: EPISODE, startPositionTicks: 0, maxPositionTicks: 20 * MINUTE * 10_000 });
      expect(buildWatches([first, again], settings()).map((watch) => watch.sessionIds.length)).toEqual([1, 1]);
    });
  });

  it('estime la complétion par la durée jouée quand la position est inconnue (import, rattrapage)', () => {
    // L'import Jellystat n'écrit jamais de position atteinte (ni le rattrapage, quand Jellyfin n'en donne pas).
    const imported = session({ start: 0, minutes: 60, isEstimated: true, startPositionTicks: position(10), maxPositionTicks: null });
    expect(sessionCompletion(imported)).toEqual({ positional: null, estimated: 0.5 });
    expect(buildWatches([imported], settings())[0]).toMatchObject({ maxCompletion: 0.5, completionEstimated: true, isCompleted: false });
  });

  it('plafonne la complétion à 100 % et la laisse vide si la durée du média est inconnue', () => {
    expect(buildWatches([session({ start: 0, minutes: 180, isEstimated: true })], settings())[0]?.maxCompletion).toBe(1);
    const unknownRuntime = buildWatches([session({ start: 0, minutes: 60, runtimeTicks: null })], settings())[0];
    expect(unknownRuntime).toMatchObject({ maxCompletion: null, isCompleted: false, isCounted: true });
  });
});

describe('règles statistiques : regroupement des reprises', () => {
  it('regroupe une reprise dans la fenêtre (le film est terminé en deux fois)', () => {
    const watches = buildWatches(
      [
        session({ start: 0, minutes: 50, maxPositionTicks: position(42) }),
        session({ start: 50 + 120, minutes: 65, maxPositionTicks: position(95) }), // 2 h plus tard
      ],
      settings(),
    );
    expect(watches).toHaveLength(1);
    expect(watches[0]).toMatchObject({ totalPlayMs: 115 * MINUTE, maxCompletion: 0.95, isCompleted: true, lastEndedAt: at(235) });
    expect(watches[0]?.sessionIds).toHaveLength(2);
  });

  it('ne regroupe pas au-delà de la fenêtre, ni avec une fenêtre nulle', () => {
    const sessions = [session({ start: 0, minutes: 50, maxPositionTicks: position(42) }), session({ start: 50 + 241, minutes: 65 })];
    expect(buildWatches(sessions, settings())).toHaveLength(2); // 4 h 01 d'écart
    expect(buildWatches(sessions, settings({ resumeWindowHours: 5 }))).toHaveLength(1);
    const overlapping = [session({ start: 0, minutes: 30 }), session({ start: 10, minutes: 30 })];
    expect(buildWatches(overlapping, settings({ resumeWindowHours: 0 }))).toHaveLength(2);
  });

  it("ne regroupe pas après un visionnage terminé : revoir le film compte comme un nouveau visionnage", () => {
    const watches = buildWatches(
      [session({ start: 0, minutes: 115, maxPositionTicks: position(97) }), session({ start: 130, minutes: 20, maxPositionTicks: position(15) })],
      settings(),
    );
    expect(watches).toHaveLength(2);
    expect(watches.map((watch) => watch.isCompleted)).toEqual([true, false]);
  });

  it('additionne les durées estimées des reprises importées pour la complétion', () => {
    const watches = buildWatches(
      [session({ start: 0, minutes: 60, isEstimated: true }), session({ start: 90, minutes: 50, isEstimated: true })],
      settings(),
    );
    expect(watches).toHaveLength(1);
    expect(watches[0]).toMatchObject({ maxCompletion: 0.9167, completionEstimated: true, isCompleted: true });
  });

  it("garde séparés les utilisateurs et les médias, et l'ordre d'entrée est indifférent", () => {
    const sessions = [
      session({ start: 60, minutes: 30, userId: 'u2' }),
      session({ start: 0, minutes: 30, itemId: 'm2' }),
      session({ start: 40, minutes: 30 }),
      session({ start: 0, minutes: 30 }),
    ];
    const watches = buildWatches(sessions, settings());
    const pairs = watches.map((watch) => `${watch.userId}/${watch.itemId}:${watch.sessionIds.length}`).sort();
    expect(pairs).toEqual(['u1/m1:2', 'u1/m2:1', 'u2/m1:1']);
    expect(buildWatches([...sessions].reverse(), settings()).map((w) => w.sessionIds.join()).sort()).toEqual(
      watches.map((w) => w.sessionIds.join()).sort(),
    );
  });

  it('applique la durée minimale au visionnage entier (deux reprises de 20 s = 40 s retenues)', () => {
    const watches = buildWatches([session({ start: 0, minutes: 1 / 3 }), session({ start: 5, minutes: 1 / 3 })], settings());
    expect(watches).toHaveLength(1);
    expect(watches[0]).toMatchObject({ totalPlayMs: 40_000, isCounted: true });
  });
});

describe('règles statistiques : date et heure locales', () => {
  it('date le visionnage à son début (réglage « start »), dans le fuseau des statistiques', () => {
    // Commencé à 23 h 50 (heure de Paris) le samedi 21/11, terminé le dimanche.
    const watch = buildWatches([session({ start: 0, minutes: 90, startedAt: new Date('2026-11-21T22:50:00Z'), endedAt: new Date('2026-11-22T00:20:00Z') })], settings({ watchDate: 'start' }))[0];
    expect(watch?.local).toEqual({ date: '2026-11-21', week: '2026-W47', month: '2026-11', year: 2026, hour: 23, dow: 6 });
    // Réglage par défaut (« end ») : le dimanche 22/11 à 1 h 20, semaine ISO 47, 7e jour.
    const ended = buildWatches([session({ start: 0, minutes: 90, startedAt: new Date('2026-11-21T22:50:00Z'), endedAt: new Date('2026-11-22T00:20:00Z') })], settings())[0];
    expect(ended?.local).toEqual({ date: '2026-11-22', week: '2026-W47', month: '2026-11', year: 2026, hour: 1, dow: 7 });
    const utc = buildWatches([session({ start: 0, minutes: 90, startedAt: new Date('2026-11-21T22:50:00Z') })], settings({ timezone: 'UTC', watchDate: 'start' }))[0];
    expect(utc?.local).toMatchObject({ date: '2026-11-21', hour: 22 });
  });

  it('reprend la dernière série et la dernière bibliothèque connues', () => {
    const watch = buildWatches(
      [session({ start: 0, minutes: 30, libraryId: null }), session({ start: 40, minutes: 30, libraryId: 'lib-synchro' })],
      settings(),
    )[0];
    expect(watch?.libraryId).toBe('lib-synchro');
  });
});

describe('règles statistiques : date d’un visionnage (réglage « watchDate »)', () => {
  // Vendredi 20/11 à 20 h (Paris) : 45 min ; reprise le 22/11 à 23 h 30 UTC, finie le 23/11 à 0 h 45 UTC (1 h 45 à Paris).
  const monday = () => session({ start: 0, minutes: 45, startPositionTicks: 0, maxPositionTicks: position(37) });
  const wednesday = () => session({ start: 2 * 24 * 60 + 270, minutes: 75, startPositionTicks: position(37), maxPositionTicks: position(99) });

  it('« start » : jour et heure du début de la première lecture', () => {
    const [watch] = buildWatches([monday(), wednesday()], settings({ watchDate: 'start' }));
    expect(watch?.sessionIds).toHaveLength(2);
    expect(watch?.watchedAt).toEqual(at(0));
    expect(watch?.local).toMatchObject({ date: '2026-11-20', hour: 20 });
  });

  it('« end » (par défaut) : jour et heure de la fin de la dernière lecture, dans le fuseau des statistiques', () => {
    const [watch] = buildWatches([monday(), wednesday()], settings());
    expect(watch?.watchedAt).toEqual(at(2 * 24 * 60 + 345));
    expect(watch?.firstStartedAt).toEqual(at(0));
    expect(watch?.local).toMatchObject({ date: '2026-11-23', hour: 1 });
  });
});

describe('règles statistiques : reprise par position, au-delà de la fenêtre', () => {
  /** Position à `minutes` minutes du début du film. */
  const ticksAt = (minutes: number) => minutes * MINUTE * 10_000;
  const DAY = 24 * 60;
  /** Lundi : 45 min depuis le début, sans finir le film (2 h). */
  const monday = () => session({ start: 0, minutes: 45, startPositionTicks: 0, maxPositionTicks: ticksAt(45) });
  /** Vendredi (4 jours plus tard) : lecture jusqu'à la fin, depuis `from` minutes. */
  const friday = (from: number, overrides: Partial<StatsSession> = {}) =>
    session({ start: 4 * DAY, minutes: 120 - from, startPositionTicks: ticksAt(from), maxPositionTicks: ticksAt(118), ...overrides });

  it('regroupe une reprise là où le film s’était arrêté, quatre jours plus tard', () => {
    const watches = buildWatches([monday(), friday(45)], settings());
    expect(watches).toHaveLength(1);
    expect(watches[0]).toMatchObject({ totalPlayMs: 120 * MINUTE, isCompleted: true, firstStartedAt: at(0) });
  });

  it('regroupe aussi une reprise avec retour en arrière (départ à 10 min, au-delà de 5 %)', () => {
    expect(buildWatches([monday(), friday(10)], settings())).toHaveLength(1);
  });

  it('compte un nouveau visionnage quand le film est recommencé (départ sous 5 %)', () => {
    expect(buildWatches([monday(), friday(0)], settings())).toHaveLength(2);
    // 5 % de 2 h = 6 min : un départ à 5 min est un recommencement, à 6 min une reprise.
    expect(buildWatches([monday(), friday(5)], settings())).toHaveLength(2);
    expect(buildWatches([monday(), friday(6)], settings())).toHaveLength(1);
    expect(buildWatches([monday(), friday(5)], settings({ resumeMinPercent: 4 }))).toHaveLength(1);
  });

  it('respecte le délai maximal, et se désactive avec un délai de 0 jour', () => {
    const late = friday(45, { startedAt: at(31 * DAY), endedAt: at(31 * DAY + 75) });
    expect(buildWatches([monday(), late], settings())).toHaveLength(2);
    expect(buildWatches([monday(), late], settings({ resumeMaxDays: 40 }))).toHaveLength(1);
    expect(buildWatches([monday(), friday(45)], settings({ resumeMaxDays: 0 }))).toHaveLength(2);
  });

  it('ne reprend pas un visionnage terminé', () => {
    const finished = session({ start: 0, minutes: 115, startPositionTicks: 0, maxPositionTicks: ticksAt(116) });
    expect(buildWatches([finished, friday(45)], settings())).toHaveLength(2);
  });

  it('import Jellystat : regroupe seulement si le départ prolonge la lecture précédente (±10 min)', () => {
    const imported = (start: number, minutes: number, from: number) =>
      session({ start, minutes, startPositionTicks: ticksAt(from), isEstimated: true });
    const first = () => imported(0, 60, 0); // arrêt estimé à 60 min
    expect(buildWatches([first(), imported(3 * DAY, 60, 60)], settings())).toHaveLength(1);
    expect(buildWatches([first(), imported(3 * DAY, 58, 62)], settings())).toHaveLength(1);
    // Retour en arrière de 8 min : reprise.
    expect(buildWatches([first(), imported(3 * DAY, 60, 52)], settings())).toHaveLength(1);
    // Départ à 20 min : retour en arrière, ou ligne fusionnée par Jellystat ; on ne regroupe pas.
    expect(buildWatches([first(), imported(3 * DAY, 60, 20)], settings())).toHaveLength(2);
    expect(buildWatches([first(), imported(3 * DAY, 60, 49)], settings())).toHaveLength(2);
  });

  it('import Jellystat, départ précédent inconnu : l’arrêt estimé du visionnage (part vue × durée) sert de repère', () => {
    const unknownStart = () => session({ start: 0, minutes: 60, isEstimated: true }); // 50 % : arrêt estimé à 60 min
    const resumed = (from: number) => session({ start: 3 * DAY, minutes: 60, startPositionTicks: ticksAt(from), isEstimated: true });
    const watches = buildWatches([unknownStart(), resumed(60)], settings());
    expect(watches).toHaveLength(1);
    expect(watches[0]).toMatchObject({ maxCompletion: 1, isCompleted: true });
    expect(buildWatches([unknownStart(), resumed(30)], settings())).toHaveLength(2);
  });

  it('rattrapage par le journal (position inconnue) : seule la fenêtre de reprise s’applique', () => {
    const caughtUp = friday(45, { startPositionTicks: null, maxPositionTicks: null, isEstimated: true });
    expect(buildWatches([monday(), caughtUp], settings())).toHaveLength(2);
  });

  it('rattrapage avec la position donnée par Jellyfin : reprise si le départ prolonge l’arrêt précédent (±10 min)', () => {
    // Lundi : arrêt à 45 min (suivi en direct). Vendredi, rattrapé : 70 min jouées, fin à 118 min.
    const caughtUp = (from: number) => friday(from, { isEstimated: true, playDurationMs: (118 - from) * MINUTE });
    const [watch] = buildWatches([monday(), caughtUp(48)], settings());
    expect(watch).toMatchObject({ sessionIds: expect.any(Array), isCompleted: true });
    expect(watch?.sessionIds).toHaveLength(2);
    // Départ calculé à 20 min (pauses comptées dans le temps joué, ou retour en arrière) : pas de reprise.
    expect(buildWatches([monday(), caughtUp(20)], settings())).toHaveLength(2);
  });

  describe('départ déduit : épisode suivant lancé aussitôt après', () => {
    /** Épisode de 24 min 06 s, en ticks. */
    const EPISODE = (24 * 60 + 6) * 1000 * 10_000;
    const episode = (start: number, minutes: number, overrides: Partial<StatsSession> = {}) =>
      session({
        start,
        minutes,
        mediaType: 'Episode',
        seriesId: 's1',
        runtimeTicks: EPISODE,
        startPositionTicks: 0,
        isEstimated: true,
        ...overrides,
      });

    it('cas réel : 15 min 30 un jour, 6 min 12 le lendemain notées depuis 0, épisode suivant juste après : un seul visionnage terminé', () => {
      const first = episode(0, 15.5);
      const second = episode(DAY, 6.2, { followedByOtherEpisode: true });
      const watches = buildWatches([first, second], settings());
      expect(watches).toHaveLength(1);
      expect(watches[0]).toMatchObject({ totalPlayMs: 21.7 * MINUTE, completionEstimated: true, isCompleted: true });
      // Sans l'épisode suivant, le départ noté (0) fait foi : deux visionnages, aucun terminé.
      const split = buildWatches([first, episode(DAY, 6.2)], settings());
      expect(split).toHaveLength(2);
      expect(split.every((watch) => !watch.isCompleted)).toBe(true);
    });

    it('épisode sauté (quelques secondes, puis le suivant) : pas de reprise, le départ déduit est trop loin', () => {
      const first = episode(0, 3);
      const skipped = episode(DAY, 0.5, { followedByOtherEpisode: true });
      expect(buildWatches([first, skipped], settings())).toHaveLength(2);
    });

    it('lecture déjà longue (75 % ou plus) : c’est un visionnage complet, pas une reprise', () => {
      const first = episode(0, 12);
      const full = episode(DAY, 20, { followedByOtherEpisode: true });
      expect(buildWatches([first, full], settings())).toHaveLength(2);
    });

    it('ne s’applique qu’aux lectures estimées, jamais au suivi en direct', () => {
      const first = episode(0, 15.5);
      const live = episode(DAY, 6.2, { followedByOtherEpisode: true, isEstimated: false, maxPositionTicks: EPISODE });
      expect(buildWatches([first, live], settings())).toHaveLength(2);
    });
  });

  it('la part vue d’une lecture rattrapée vient de sa position quand Jellyfin l’a donnée', () => {
    const caughtUp = session({ start: 0, minutes: 100, isEstimated: true, maxPositionTicks: position(60) });
    expect(sessionCompletion(caughtUp)).toEqual({ positional: 0.6, estimated: null });
    // Import Jellystat (aucune position atteinte) : toujours le temps joué.
    expect(sessionCompletion(session({ start: 0, minutes: 60, isEstimated: true }))).toEqual({ positional: null, estimated: 0.5 });
  });
});
