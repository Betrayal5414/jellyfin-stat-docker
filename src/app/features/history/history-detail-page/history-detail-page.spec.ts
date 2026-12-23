import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { HistoryDetailResponse, PlaybackEventDto } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { playbackSession } from '../../../../testing/history-fixtures';
import { answerConfirmations, axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { HistoryDetailPage, countedLabel, countedSummary, displayedEvents, eventSessions, pauseDuration, pauseMarks, payloadTranscoding } from './history-detail-page';

const event = (id: number, type: PlaybackEventDto['type'], payload: unknown): PlaybackEventDto => ({
  id, type, source: 'websocket', occurredAt: '2026-11-23T19:00:00.000Z', receivedAt: '2026-11-23T19:00:00.100Z', sessionId: 9,
  jellyfinSessionId: 'jf-1', userId: null, itemId: null, deviceId: null, positionTicks: 0, isPaused: false, playMethod: 'DirectPlay', payload,
});
const detail: HistoryDetailResponse = {
  session: playbackSession(),
  events: [event(1, 'start', { PlayState: { PositionTicks: 0 } }), event(2, 'progress', null), event(3, 'stop', { PlayState: { PositionTicks: 27000000000 } })],
};

describe('événements affichés', () => {
  const journal = (id: number, type: PlaybackEventDto['type']): PlaybackEventDto => ({ ...event(id, type, null), source: 'activity_log', playMethod: null, positionTicks: null });
  const events = [journal(1, 'start'), event(2, 'start', null), event(3, 'pause', null), journal(4, 'stop')];

  it('masque le journal d’activité sur une lecture suivie en direct, qui en double les événements', () => {
    expect(displayedEvents(playbackSession({ source: 'websocket' }), events).map((e) => e.id)).toEqual([2, 3]);
  });

  it('le garde sur une lecture créée par le rattrapage, dont il est la seule trace', () => {
    expect(displayedEvents(playbackSession({ source: 'activity_log' }), [journal(1, 'start'), journal(2, 'stop')]).map((e) => e.id)).toEqual([1, 2]);
  });
});

describe('méthode de chaque événement', () => {
  const INFO = { VideoCodec: 'hevc', AudioCodec: 'aac', Container: 'mp4', IsVideoDirect: true, IsAudioDirect: false, TranscodeReasons: ['AudioCodecNotSupported'] };

  it('lit le transcodage dans les données d’origine', () => {
    expect(payloadTranscoding({ TranscodingInfo: INFO })).toMatchObject({ audioCodec: 'aac', isAudioDirect: false, reasons: ['AudioCodecNotSupported'], bitrate: null });
    expect(payloadTranscoding({ PlayState: {} })).toBeNull();
    expect(payloadTranscoding(null)).toBeUndefined();
  });

  it('une progression reprend le transcodage du dernier événement qui en avait ; une lecture directe n’en a pas', () => {
    const transcode = (id: number, type: PlaybackEventDto['type'], payload: unknown) => ({ ...event(id, type, payload), playMethod: 'Transcode' });
    const sessions = eventSessions(playbackSession({ playMethod: 'Transcode', transcoding: null }), [
      transcode(1, 'start', { TranscodingInfo: INFO }),
      transcode(2, 'progress', null),
      event(3, 'stream_change', { PlayState: {} }),
    ]);
    expect(sessions.get(2)?.[0]?.transcoding?.reasons).toEqual(['AudioCodecNotSupported']);
    expect(sessions.get(2)?.[0]?.playMethod).toBe('Transcode');
    expect(sessions.get(3)?.[0]).toMatchObject({ playMethod: 'DirectPlay', transcoding: null });
  });
});

describe('détail d’une lecture', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HistoryDetailPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(id: string, respond: (request: ReturnType<HttpTestingController['expectOne']>) => void) {
    const fixture = TestBed.createComponent(HistoryDetailPage);
    fixture.componentRef.setInput('id', id);
    TestBed.tick();
    respond(http.expectOne(`api/v1/history/${id}`));
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('affiche la session, ses informations et ses événements bruts, sans violation AXE', async () => {
    const { element } = await render('9', (request) => request.flush(detail));
    expect(element.querySelector('h1')?.textContent).toBe('Série - Le froid');
    expect(element.textContent).toContain('Saison 1 · Épisode 2');
    // Bandeau : anneau de la part regardée, temps joué et pause, début, fin.
    const text = element.textContent ?? '';
    expect(element.querySelector('[role="img"][aria-label="90 % du média regardé"]')).not.toBeNull();
    expect(text).toContain('45:00');
    expect(text).toContain('sur 50:00');
    expect(text).toContain('42 min');
    expect(text).toContain('3 min en pause');
    expect(text).toContain('Arrêt de la lecture');
    expect(text).not.toContain('Provenance :');
    const facts = Object.fromEntries([...element.querySelectorAll('dl > div')].map((line) => [line.querySelector('dt')?.textContent, line.querySelector('dd')?.textContent?.trim()]));
    expect(facts).toEqual({ Appareil: 'Salon', Application: expect.any(String), 'Méthode de lecture': 'Directe', Statistiques: 'Comptée' });
    const rows = [...element.querySelectorAll('tbody tr')];
    expect(rows.map((row) => row.querySelectorAll('td')[2]?.textContent?.trim())).toEqual(['Démarrage', 'Progression', 'Arrêt']);
    // Une progression ne conserve pas ses données d'origine (décision D9) : pas de bouton pour les déplier,
    // seulement l'étiquette cliquable de sa méthode.
    expect(rows[1]?.querySelector('button:not(.method-tag__button)')).toBeNull();
    expect(rows[1]?.querySelector('.method-tag__button')?.textContent?.trim()).toBe('Directe');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('supprime définitivement la lecture après confirmation, puis revient à l’historique', async () => {
    answerConfirmations(true);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const { element } = await render('9', (request) => request.flush(detail));
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Supprimer définitivement'))!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const request = http.expectOne('api/v1/history/delete');
    expect(request.request.body).toEqual({ ids: [9] });
    request.flush({ deleted: 1, skipped: 0 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(navigate).toHaveBeenCalledWith(['/historique']);
  });

  it('ne propose pas de supprimer une lecture en cours', async () => {
    const { element } = await render('9', (request) => request.flush({ ...detail, session: playbackSession({ state: 'active', endedAt: null }) }));
    const button = [...element.querySelectorAll<HTMLButtonElement>('button')].find((entry) => entry.textContent?.includes('Supprimer définitivement'))!;
    expect(button.disabled).toBe(true);
    expect(element.textContent).toContain('Lecture en cours : elle pourra être supprimée une fois terminée.');
  });

  it('déplie les données d’origine d’un événement', async () => {
    const { fixture, element } = await render('9', (request) => request.flush(detail));
    const button = element.querySelector<HTMLButtonElement>('tbody button')!;
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(element.querySelector('pre')?.textContent).toContain('"PositionTicks": 0');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('réunit les progressions consécutives sur une ligne, dépliable', async () => {
    const at = (id: number, type: PlaybackEventDto['type'], seconds: number) => ({
      ...event(id, type, type === 'progress' ? null : {}),
      occurredAt: new Date(Date.UTC(2026, 10, 23, 19, 0, seconds)).toISOString(),
      positionTicks: seconds * 10_000_000,
    });
    const events = [at(1, 'start', 0), at(2, 'progress', 30), at(3, 'progress', 60), at(4, 'progress', 90), at(5, 'stop', 100)];
    const { fixture, element } = await render('9', (request) => request.flush({ ...detail, events }));
    const types = () => [...element.querySelectorAll('tbody tr')].map((row) => row.querySelectorAll('td')[2]?.textContent?.trim());
    expect(types()).toEqual(['Démarrage', '3 progressions', 'Arrêt']);
    const toggle = element.querySelector<HTMLButtonElement>('button[aria-label="Afficher les 3 progressions"]')!;
    expect(element.querySelector('tbody tr:nth-child(2)')?.textContent).toContain('0:30 à 1:30');
    toggle.click();
    await fixture.whenStable();
    expect(types()).toEqual(['Démarrage', '3 progressions', 'Progression', 'Progression', 'Progression', 'Arrêt']);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('sur téléphone, les événements bruts sont une frise au lieu du tableau, sans violation AXE', async () => {
    stubPhone(true);
    try {
      const { element } = await render('9', (request) => request.flush(detail));
      expect(element.querySelector('p-table')).toBeNull();
      expect(element.querySelectorAll('app-event-timeline [role="listitem"]')).toHaveLength(3);
      expect(await axeViolations(element)).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('montre une avance rapide sur une ligne et la partie sautée sur la frise', async () => {
    // Récapitulatif sauté (Wholphin) : micro-pauses pendant le déplacement, de 0:11 à 2:33.
    const at = (id: number, type: PlaybackEventDto['type'], ms: number, position: number) => ({
      ...event(id, type, {}),
      occurredAt: new Date(Date.UTC(2026, 11, 1, 18, 44, 31) + ms).toISOString(),
      positionTicks: Math.round(position * 10_000_000),
      isPaused: type === 'pause',
    });
    const events = [
      { ...at(1, 'start', 0, 0), positionTicks: null },
      at(2, 'pause', 1_900, 11.9),
      at(3, 'resume', 3_600, 61.9),
      at(4, 'pause', 4_300, 72.5),
      at(5, 'resume', 4_900, 72.5),
      at(6, 'pause', 7_700, 153.4),
      at(7, 'resume', 8_200, 153.4),
      at(8, 'progress', 38_200, 183.4),
      at(9, 'stop', 68_200, 213.4),
    ];
    const session = playbackSession({ startedAt: events[0]!.occurredAt, startPositionTicks: 0, maxPositionTicks: 2_134_000_000, runtimeTicks: 30_515_200_000 });
    const { element } = await render('9', (request) => request.flush({ session, events }));
    const types = [...element.querySelectorAll('tbody tr')].map((row) => row.querySelectorAll('td')[2]?.textContent?.trim().replace(/\s+/g, ' '));
    expect(types).toEqual(['Démarrage', 'Avance rapide 2 min sautées', 'Progression', 'Arrêt']);
    expect(element.querySelector('tbody tr:nth-child(2)')?.textContent).toContain('0:11 à 2:33');
    expect(element.textContent).toContain('Sauté : 2 min (1 avance rapide)');
    // Les micro-pauses n'ont pas de trait sur la frise.
    expect(element.querySelectorAll('.frise__pause')).toHaveLength(0);
    expect(element.querySelectorAll('.frise__skipped')).toHaveLength(1);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('place les pauses sur la frise, avec leur moment et leur durée', () => {
    // Heure locale fixée dans les données : le résultat ne dépend pas du fuseau de la machine.
    const local = (minutes: number, seconds: number) => new Date(2026, 11, 1, 12, minutes, seconds).toISOString();
    const pause = { ...event(1, 'pause', {}), occurredAt: local(52, 30), positionTicks: 390 * 10_000_000 };
    const resume = { ...event(2, 'resume', {}), occurredAt: local(52, 33), positionTicks: 390 * 10_000_000 };
    const runtime = 3_402 * 10_000_000;
    expect(pauseMarks([pause, resume], runtime, 'en-US')).toEqual([
      { left: (390 / 3_402) * 100, time: '12h52', position: 'Pause à 00:06:30', duration: 'Pendant 03 sec' },
    ]);
    expect(pauseMarks([pause], runtime, 'en-US')[0]?.duration).toBeNull();
    expect(pauseMarks([pause, resume], null, 'en-US')).toEqual([]);
  });

  it('écrit la durée d’une pause en secondes, minutes ou heures', () => {
    expect(pauseDuration(3_000)).toBe('03 sec');
    expect(pauseDuration(135_000)).toBe('02 min');
    expect(pauseDuration(3_735_000)).toBe('01h02');
  });

  it('résume l’état statistique', () => {
    expect(countedSummary(true)).toEqual({ value: 'Comptée', reason: null });
    expect(countedSummary(false)).toEqual({ value: 'Non comptée', reason: 'Lecture trop courte' });
    expect(countedSummary(true, '2026-11-23T20:00:00.000Z')).toEqual({ value: 'Non comptée', reason: 'Lecture masquée' });
  });

  it('annonce une lecture introuvable, sans notification', async () => {
    const add = vi.spyOn(TestBed.inject(MessageService), 'add');
    const { element } = await render('999', (request) => request.flush({ error: { code: 'NOT_FOUND', message: 'Session introuvable.' } }, { status: 404, statusText: 'Not Found' }));
    expect(element.querySelector('h1')?.textContent).toBe('Lecture introuvable');
    expect(element.textContent).toContain('Cette lecture n’existe pas ou plus.');
    expect(add).not.toHaveBeenCalled();
  });

  it('explique l’état statistique', () => {
    expect(countedLabel(false)).toBe('Non comptée : lecture trop courte');
    expect(countedLabel(null)).toContain('utilisateur exclu');
  });
});
