import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { backupList, exclusions, jellyfinSettings, liveStatus, statsSettings, syncRuns, syncStatus, systemInfo } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus, stubResizeObserver } from '../../../../testing/test-helpers';
import { SettingsPage } from './settings-page';

beforeAll(() => stubResizeObserver());

const RESPONSES: Record<string, object> = {
  'api/v1/settings/jellyfin': jellyfinSettings,
  // Bilan de l'onglet Jellyfin : test de la connexion enregistrée.
  'api/v1/settings/jellyfin/test': { ok: true, latencyMs: 42, server: { id: 'srv', name: 'Maison', version: '12.4.0' }, userCount: 15, capabilities: { supported: true, sessionsWebSocket: true }, warnings: [] },
  'api/v1/live/status': liveStatus,
  'api/v1/sync/status': syncStatus,
  'api/v1/sync/runs': syncRuns,
  'api/v1/settings/stats': statsSettings,
  'api/v1/settings/exclusions': exclusions,
  'api/v1/history': { items: [], total: 0 },
  'api/v1/imports': { items: [], current: null },
  'api/v1/backups': backupList,
  'api/v1/system/info': systemInfo,
};

describe('page Paramètres', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [SettingsPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Répond à toutes les requêtes en attente ; renvoie leurs adresses. */
  async function flush(fixture: ComponentFixture<SettingsPage>): Promise<string[]> {
    const urls: string[] = [];
    for (let round = 0; round < 3; round += 1) {
      TestBed.tick();
      for (const request of http.match(() => true)) {
        urls.push(request.request.url);
        request.flush(RESPONSES[request.request.url] ?? {});
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return urls;
  }

  it('ouvre l’onglet Jellyfin, sans charger les autres, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    const urls = await flush(fixture);
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('h1')?.textContent).toBe('Paramètres');
    expect([...element.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent?.trim())).toEqual([
      'Jellyfin', 'Compte', 'Synchronisation', 'Statistiques', 'Exclusions', 'Apparence', 'Données', 'À propos',
    ]);
    expect(urls).toContain('api/v1/settings/jellyfin');
    // L'onglet Jellyfin lit l'état des tâches pour son bilan, mais rien des autres onglets.
    expect(urls).not.toContain('api/v1/settings/stats');
    expect(urls).not.toContain('api/v1/system/info');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('ouvre l’onglet demandé par l’adresse', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.componentRef.setInput('onglet', 'synchronisation');
    const urls = await flush(fixture);
    expect(urls).toContain('api/v1/sync/status');
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe('Synchronisation');
  });

  it('amène l’onglet ouvert dans la partie visible de la barre d’onglets', async () => {
    const shown: (string | undefined)[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this.textContent?.trim());
    };
    try {
      const fixture = TestBed.createComponent(SettingsPage);
      fixture.componentRef.setInput('onglet', 'donnees');
      await flush(fixture);
      expect(shown).toContain('Données');
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('inscrit l’onglet choisi dans l’adresse', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SettingsPage);
    await flush(fixture);
    const element = fixture.nativeElement as HTMLElement;
    [...element.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) => tab.textContent?.includes('À propos'))?.click();
    const urls = await flush(fixture);
    expect(urls).toContain('api/v1/system/info');
    expect(navigate).toHaveBeenCalledWith([], { queryParams: { onglet: 'a-propos' }, replaceUrl: true });
  });
});
