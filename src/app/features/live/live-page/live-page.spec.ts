import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { LiveSessionsResponse } from '@contracts';
import { liveSession } from '../../../../testing/live-fixtures';
import { axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { LIVE_REFRESH_MS, LivePage } from './live-page';

const connected: LiveSessionsResponse['realtime'] = { mode: 'websocket', connected: true, lastSnapshotAt: '2026-11-24T20:10:00.000Z', detail: null };

describe('LivePage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [LivePage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    http.verify();
  });

  async function render(body: LiveSessionsResponse | 'error') {
    const fixture = TestBed.createComponent(LivePage);
    TestBed.tick();
    const request = http.expectOne('api/v1/live/sessions');
    if (body === 'error') request.flush(null, { status: 0, statusText: 'Unknown Error' });
    else request.flush(body);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('téléphone et tablette : une liste au lieu du tableau', async () => {
    stubPhone(true);
    const { element } = await render({ realtime: connected, sessions: [liveSession()] });
    expect(element.querySelector('app-live-sessions-table')).toBeNull();
    expect(element.querySelectorAll('app-live-session-list li')).toHaveLength(1);
  });

  it('affiche une ligne par lecture en cours, et leur nombre, sans violation AXE', async () => {
    // Deux personnes regardent le même épisode : leurs lignes restent distinctes.
    const bruno = liveSession({ jellyfinSessionId: 'jf-session-2', state: 'paused', user: { id: 'b2'.padEnd(32, '0'), name: 'Bruno', primaryImageTag: null } });
    const { element } = await render({ realtime: connected, sessions: [liveSession(), bruno] });
    expect(element.querySelector('h1')?.textContent).toBe('En direct');
    expect(element.querySelectorAll('app-live-sessions-table tbody tr')).toHaveLength(2);
    expect(element.querySelector('[aria-live="polite"]')?.textContent).toBe('2 lectures en cours');
    expect(element.querySelector('p-message')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('annonce l’absence de lecture', async () => {
    const { element } = await render({ realtime: connected, sessions: [] });
    expect(element.querySelector('[aria-live="polite"]')?.textContent).toBe('Aucune lecture en cours');
    expect(element.querySelector('app-empty-state h2')?.textContent).toBe('Aucune lecture en cours');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('prévient quand le suivi en temps réel est inactif', async () => {
    const { element } = await render({ realtime: { mode: 'idle', connected: false, lastSnapshotAt: null, detail: 'connexion Jellyfin non configurée' }, sessions: [] });
    expect(element.querySelector('p-message')?.textContent).toContain('Le suivi en temps réel est inactif : connexion Jellyfin non configurée.');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('traduit l’erreur de Jellyfin qui a arrêté le suivi, sans double point', async () => {
    const realtime = { mode: 'idle', connected: false, lastSnapshotAt: null, detail: 'Jellyfin is unreachable.', detailKey: 'jellyfin.unreachable' } as const;
    const { element } = await render({ realtime, sessions: [] });
    const text = element.querySelector('p-message')?.textContent ?? '';
    expect(text).toContain('Le suivi en temps réel est inactif : Jellyfin est injoignable. Les lectures affichées');
    expect(text).not.toContain('..');
  });

  it('prévient quand le serveur ne répond pas, sans notification', async () => {
    const { element } = await render('error');
    expect(element.querySelector('p-message')?.textContent).toContain('Impossible de joindre le serveur');
    expect(element.querySelector('app-empty-state')).toBeNull();
  });

  it('interroge de nouveau le serveur toutes les 3 s', async () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(LivePage);
    TestBed.tick();
    http.expectOne('api/v1/live/sessions').flush({ realtime: connected, sessions: [] });
    await vi.advanceTimersByTimeAsync(LIVE_REFRESH_MS - 1);
    http.expectNone('api/v1/live/sessions');

    await vi.advanceTimersByTimeAsync(1);
    TestBed.tick();
    http.expectOne('api/v1/live/sessions').flush({ realtime: connected, sessions: [liveSession()] });
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('app-live-sessions-table tbody tr')).toHaveLength(1);
    // Page quittée : plus aucune requête.
    fixture.destroy();
    await vi.advanceTimersByTimeAsync(LIVE_REFRESH_MS * 3);
    http.expectNone('api/v1/live/sessions');
  });
});
