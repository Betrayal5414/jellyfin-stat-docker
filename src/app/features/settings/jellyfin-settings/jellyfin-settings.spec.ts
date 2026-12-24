import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { JellyfinTestResponse, SyncStatusResponse } from '@contracts';
import { jellyfinSettings, liveStatus, syncJob } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { JellyfinSettings, checksSummary, connectionChecks } from './jellyfin-settings';

const success: JellyfinTestResponse = {
  ok: true,
  latencyMs: 42,
  server: { id: 'srv', name: 'Maison', version: '12.4.0' },
  userCount: 15,
  capabilities: { supported: true, sessionsWebSocket: true },
  warnings: [],
};

const reconcile = syncJob({ name: 'activity_reconcile', label: 'Rattrapage par le journal d’activité', lastRunAt: '2026-11-24T09:00:00.000Z' });
const jobs: SyncStatusResponse = { jobs: [syncJob(), reconcile] };

/** « 24/11 à 10:00 » dans le fuseau de la machine qui lance les tests (Paris sur le poste, UTC chez GitHub). */
function dayClock(iso: string): string {
  const date = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(date.getDate())}/${two(date.getMonth() + 1)} à ${two(date.getHours())}:${two(date.getMinutes())}`;
}

describe('onglet Jellyfin', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [JellyfinSettings], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Le test de la connexion enregistrée part à l'ouverture, corps vide. */
  function answerHealth(response: JellyfinTestResponse = success): void {
    const request = http.expectOne((r) => r.method === 'POST' && r.url === 'api/v1/settings/jellyfin/test');
    expect(request.request.body).toEqual({});
    request.flush(response);
  }

  async function render(health: JellyfinTestResponse = success): Promise<{ fixture: ComponentFixture<JellyfinSettings>; element: HTMLElement }> {
    const fixture = TestBed.createComponent(JellyfinSettings);
    TestBed.tick();
    http.expectOne('api/v1/settings/jellyfin').flush(jellyfinSettings);
    http.expectOne('api/v1/live/status').flush(liveStatus);
    http.expectOne('api/v1/sync/status').flush(jobs);
    answerHealth(health);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  const settle = async (fixture: ComponentFixture<unknown>) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
  };

  /** Lignes du bilan : « libellé : état lu à voix haute ». */
  const checkLines = (element: HTMLElement) =>
    [...element.querySelectorAll('.check')].map((line) => line.querySelector('.font-medium')?.textContent?.replace(/\s+/g, ' ').trim());

  it('fait le bilan de la connexion enregistrée et présente le formulaire, sans violation AXE', async () => {
    const { element } = await render();
    const title = element.querySelector('.p-card-title');
    expect(title?.querySelector('[role="heading"]')?.textContent).toBe('Bilan de la connexion');
    expect(title?.querySelector('p-tag')?.textContent?.trim()).toBe('Tout fonctionne');
    expect(element.querySelector('.p-card-subtitle')?.textContent).toContain('Vérifié à');
    expect(checkLines(element)).toEqual([
      'Serveur joignable - Jellyfin 12.4.0 : vérifié',
      'Clé API valide : vérifié',
      'Suivi en direct : vérifié',
      'Lectures enregistrées : non vérifié',
      'Rattrapage par le journal d’activité : vérifié',
    ]);
    expect([...element.querySelectorAll('.check > i')].map((icon) => icon.classList.contains('ti-circle-check'))).toEqual([true, true, true, false, true]);
    // Une ligne par vérification, sans précision sous le libellé.
    expect(element.textContent).not.toContain('15 utilisateurs visibles');
    expect(element.querySelector<HTMLInputElement>('#jellyfin-adresse')?.value).toBe('http://127.0.0.1:8096/jellyfin');
    expect(element.querySelector<HTMLInputElement>('#jellyfin-cle')?.value).toBe('');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('signale une clé refusée : le serveur répond, la clé est en échec', async () => {
    const { element } = await render({ ok: false, error: { code: 'JELLYFIN_INVALID_API_KEY', message: 'Clé API refusée par Jellyfin.' } });
    expect(checkLines(element).slice(0, 2)).toEqual(['Serveur joignable : vérifié', 'Clé API valide : en échec']);
    expect(element.querySelector('.p-card-title p-tag')?.textContent?.trim()).toBe('1 problème');
    // Raison affichée sous la seule ligne en échec.
    expect([...element.querySelectorAll('.check__detail')].map((detail) => detail.textContent?.trim())).toEqual(['Clé API refusée par Jellyfin.']);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('relance toutes les vérifications', async () => {
    const { fixture, element } = await render();
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Vérifier à nouveau'))!.click();
    TestBed.tick();
    http.expectOne('api/v1/settings/jellyfin').flush(jellyfinSettings);
    http.expectOne('api/v1/live/status').flush(liveStatus);
    http.expectOne('api/v1/sync/status').flush(jobs);
    answerHealth();
    await fixture.whenStable();
  });

  it('teste les valeurs saisies et affiche le résultat', async () => {
    const { fixture, element } = await render();
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Tester'))?.click();
    const request = http.expectOne('api/v1/settings/jellyfin/test');
    expect(request.request.body).toEqual({ url: 'http://127.0.0.1:8096/jellyfin' });
    request.flush(success);
    await settle(fixture);
    expect(element.textContent).toContain('Connexion réussie : Maison (Jellyfin 12.4.0), 15 utilisateurs, réponse en 42 ms.');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('enregistre sans clé API quand le champ est vide (la clé enregistrée est conservée)', async () => {
    const { fixture, element } = await render();
    const key = element.querySelector<HTMLInputElement>('#jellyfin-cle')!;
    element.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const request = http.expectOne((r) => r.method === 'PUT' && r.url === 'api/v1/settings/jellyfin');
    expect(request.request.body).toEqual({ url: 'http://127.0.0.1:8096/jellyfin' });
    expect(key.value).toBe('');
    request.flush(jellyfinSettings);
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
    http.expectOne('api/v1/settings/jellyfin').flush(jellyfinSettings);
    // Bilan refait avec la nouvelle connexion.
    answerHealth();
    // État du suivi relu peu après (le temps que le suivi se reconnecte).
    await new Promise((resolve) => setTimeout(resolve, 1600));
    TestBed.tick();
    http.expectOne('api/v1/live/status').flush(liveStatus);
    await fixture.whenStable();
  });

  it('refuse une adresse invalide sans rien envoyer', async () => {
    const { fixture, element } = await render();
    const url = element.querySelector<HTMLInputElement>('#jellyfin-adresse')!;
    url.value = 'jellyfin.local';
    url.dispatchEvent(new Event('input'));
    url.dispatchEvent(new Event('blur'));
    element.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture);
    http.expectNone((r) => r.method === 'PUT');
    expect(element.textContent).toContain('Saisissez une adresse commençant par http:// ou https://.');
    expect(url.getAttribute('aria-invalid')).toBe('true');
    expect(await axeViolations(element)).toEqual([]);
  });
});

describe('bilan de la connexion', () => {
  const facts = { settings: jellyfinSettings, health: success, live: liveStatus, reconcile };

  it('attend le test de la connexion enregistrée', () => {
    const checks = connectionChecks({ ...facts, health: null });
    expect(checks.slice(0, 2).map((check) => check.state)).toEqual(['waiting', 'waiting']);
    expect(checksSummary(checks)).toEqual({ value: 'Vérification…', severity: 'info' });
  });

  it('distingue un serveur injoignable (clé non vérifiée) d’une configuration absente', () => {
    const down = connectionChecks({ ...facts, health: { ok: false, error: { code: 'JELLYFIN_UNAVAILABLE', message: 'Jellyfin ne répond pas.' } } });
    expect(down[0]).toMatchObject({ state: 'error', detail: 'Jellyfin ne répond pas.' });
    expect(down[1]?.state).toBe('unknown');
    const empty = connectionChecks({ ...facts, settings: { ...jellyfinSettings, url: null, hasApiKey: false } });
    expect(empty.slice(0, 2).map((check) => check.state)).toEqual(['error', 'error']);
    expect(checksSummary(empty).value).toBe('2 problèmes');
  });

  it('signale un suivi en direct coupé, des écritures en échec et un rattrapage suspendu', () => {
    const checks = connectionChecks({
      ...facts,
      live: {
        realtime: { ...liveStatus.realtime, connected: false, mode: 'polling', lastError: 'WebSocket fermé' },
        events: { ...liveStatus.events, failedWrites: 2, lastError: { message: 'Base injoignable', at: '2026-11-24T10:00:00.000Z' } },
      },
      reconcile: { ...reconcile, enabled: false },
    });
    expect(checks.slice(2).map((check) => [check.label, check.state, check.detail])).toEqual([
      ['Suivi en direct', 'warn', 'WebSocket fermé'],
      ['Lectures enregistrées', 'warn', 'Base injoignable'],
      ['Rattrapage par le journal d’activité', 'warn', 'Suspendu (onglet Synchronisation) : les lectures manquées ne sont plus récupérées.'],
    ]);
    expect(checks[3]?.value).toBe(dayClock('2026-11-24T10:00:00.000Z'));
    expect(checksSummary(checks)).toEqual({ value: '3 points à vérifier', severity: 'warn' });
  });

  it('traduit la dernière erreur connue du suivi en direct', () => {
    const checks = connectionChecks({
      ...facts,
      live: { ...liveStatus, realtime: { ...liveStatus.realtime, connected: false, mode: 'polling', lastError: 'Jellyfin API key rejected.', lastErrorKey: 'jellyfin.apiKeyRejected' } },
    });
    expect(checks.find((check) => check.label === 'Suivi en direct')?.detail).toBe('Clé API refusée par Jellyfin.');
  });

  it('date le dernier événement écrit et le dernier rattrapage', () => {
    const checks = connectionChecks({ ...facts, live: { ...liveStatus, events: { ...liveStatus.events, lastInsertedAt: '2026-11-24T10:00:00.000Z' } } });
    expect(checks[3]).toMatchObject({ state: 'ok', value: dayClock('2026-11-24T10:00:00.000Z') });
    expect(checks[4]).toMatchObject({ state: 'ok', value: dayClock('2026-11-24T09:00:00.000Z') });
    expect(checksSummary(checks)).toEqual({ value: 'Tout fonctionne', severity: 'success' });
  });
});
