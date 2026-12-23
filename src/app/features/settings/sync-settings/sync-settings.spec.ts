import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MessageService } from '@openng/optimus-ui/api';
import { syncJob, syncRuns, syncStatus } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { everyLabel, formatInterval, intervalOptions } from '../sync-jobs';
import { runDuration } from '../sync-runs';
import { SyncSettings } from './sync-settings';

describe('onglet Synchronisation', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [SyncSettings], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.unstubAllGlobals();
  });

  async function answer(fixture: ComponentFixture<SyncSettings>): Promise<void> {
    for (let round = 0; round < 2; round += 1) {
      TestBed.tick();
      for (const request of http.match('api/v1/sync/status')) request.flush(syncStatus);
      for (const request of http.match((r) => r.url === 'api/v1/sync/runs')) request.flush(syncRuns);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
  }

  async function render() {
    const fixture = TestBed.createComponent(SyncSettings);
    await answer(fixture);
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  /** Ouvre le journal par le lien de la dernière ligne ; il n'est chargé qu'à ce moment. */
  async function openJournal(fixture: ComponentFixture<SyncSettings>): Promise<void> {
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.journal button')!.click();
    await answer(fixture);
  }

  it('présente les tâches avec leur état et leur rôle, sans violation AXE', async () => {
    const { element } = await render();
    expect([...element.querySelectorAll('.job__title')].map((title) => title.textContent?.trim())).toEqual([
      'Catalogue : nouveautés et modifications',
      'Reconstruction des statistiques',
    ]);
    // Icône d'état à la place d'une étiquette « Réussie » ; rôle écrit sous le nom.
    expect(element.querySelector('.job__icon')?.getAttribute('aria-label')).toBe('Dernière exécution : réussie');
    expect(element.querySelector('.job__icon')?.classList).toContain('ti-circle-check');
    expect(element.querySelector('.job__name p')?.textContent).toContain('Ajoute les nouveautés');
    // Tâches actives en étiquette de l'en-tête ; pas d'alerte quand tout va bien.
    expect(element.querySelector('.p-card-title')?.textContent).toContain('2 actives sur 2');
    expect(element.querySelector('p-message')).toBeNull();
    expect(element.querySelector('.journal')?.textContent).toContain('Journal des exécutions');
    expect(element.querySelector('.journal')?.textContent?.trim()).toBe('Journal des exécutions');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('ouvre le journal dans une boîte de dialogue, sans violation AXE', async () => {
    const { fixture } = await render();
    expect(http.match((r) => r.url === 'api/v1/sync/runs')).toHaveLength(0);
    await openJournal(fixture);
    const dialog = document.querySelector<HTMLElement>('.p-dialog')!;
    expect(dialog.textContent).toContain('Journal des exécutions');
    const rows = [...dialog.querySelectorAll('tbody tr')];
    expect(rows[0]?.textContent).toContain('1 min 20 s');
    expect(rows[0]?.textContent).toContain('Réussie');
    expect(rows[1]?.textContent).toContain('Échec');
    expect(rows[1]?.textContent).toContain('Manuelle');
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it('charge les 100 dernières exécutions et les présente par pages de 10', async () => {
    const { fixture } = await render();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.journal button')!.click();
    TestBed.tick();
    const many = { items: Array.from({ length: 15 }, (_, index) => ({ ...syncRuns.items[0]!, id: 100 - index })) };
    for (const request of http.match((r) => r.url === 'api/v1/sync/runs')) {
      expect(request.request.params.get('limit')).toBe('100');
      request.flush(many);
    }
    await fixture.whenStable();
    const dialog = document.querySelector<HTMLElement>('.p-dialog')!;
    expect(dialog.querySelectorAll('tbody tr')).toHaveLength(10);
    expect(dialog.querySelector('p-paginator')?.textContent).toContain('1 à 10 sur 15');
  });

  it('remplace les tâches et le tableau par des listes sur téléphone, sans violation AXE', async () => {
    stubPhone(true);
    const { fixture, element } = await render();
    expect(element.querySelector('.job')).toBeNull();
    expect(element.querySelectorAll('app-job-list li')).toHaveLength(2);
    expect(await axeViolations(element)).toEqual([]);
    await openJournal(fixture);
    const dialog = document.querySelector<HTMLElement>('.p-dialog')!;
    expect(dialog.querySelector('p-table')).toBeNull();
    expect(dialog.querySelectorAll('app-run-list li')).toHaveLength(2);
    expect(dialog.querySelector('app-run-list li')?.textContent).toContain('Catalogue : nouveautés et modifications');
    expect(dialog.querySelector('button[aria-label="Actualiser"]')?.textContent?.trim()).toBe('');
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it('suspend une tâche dès que l’interrupteur change', async () => {
    const { fixture, element } = await render();
    element.querySelector<HTMLInputElement>('#active-catalog_recent')!.click();
    TestBed.tick();
    const request = http.expectOne((r) => r.method === 'PATCH' && r.url === 'api/v1/sync/jobs/catalog_recent');
    expect(request.request.body).toEqual({ enabled: false });
    request.flush({ job: syncJob({ enabled: false }) });
    await answer(fixture);
  });

  it('enregistre un réglage changé dans la liste du téléphone', async () => {
    stubPhone(true);
    const { fixture, element } = await render();
    const add = vi.spyOn(TestBed.inject(MessageService), 'add');
    element.querySelector<HTMLButtonElement>('app-job-list li button')!.click();
    await fixture.whenStable();
    element.querySelector<HTMLInputElement>('#active-catalog_recent')!.click();
    TestBed.tick();
    const request = http.expectOne((r) => r.method === 'PATCH' && r.url === 'api/v1/sync/jobs/catalog_recent');
    expect(request.request.body).toEqual({ enabled: false });
    request.flush({ job: syncJob({ enabled: false }) });
    await answer(fixture);
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ detail: 'Tâche suspendue : elle ne s’exécutera plus d’elle-même.' }));
  });

  it('lance une tâche à la demande', async () => {
    const { fixture, element } = await render();
    element.querySelector<HTMLButtonElement>('button[aria-label="Lancer maintenant la tâche « Reconstruction des statistiques »"]')!.click();
    TestBed.tick();
    const request = http.expectOne((r) => r.method === 'POST' && r.url === 'api/v1/sync/jobs/stats_rebuild/run');
    request.flush({ accepted: true }, { status: 202, statusText: 'Accepted' });
    await answer(fixture);
  });

  it('signale par une notification la fin d’une tâche lancée', async () => {
    const { fixture, element } = await render();
    const add = vi.spyOn(TestBed.inject(MessageService), 'add');
    const rebuild = syncStatus.jobs[1]!;
    const withRebuild = (overrides: Partial<typeof rebuild>) => ({ jobs: [syncStatus.jobs[0]!, { ...rebuild, ...overrides }] });
    element.querySelector<HTMLButtonElement>('button[aria-label="Lancer maintenant la tâche « Reconstruction des statistiques »"]')!.click();
    TestBed.tick();
    http.expectOne((r) => r.method === 'POST').flush({ accepted: true }, { status: 202, statusText: 'Accepted' });
    // Première relecture : la tâche tourne, pas encore de notification de fin.
    for (let round = 0; round < 2; round += 1) {
      TestBed.tick();
      for (const request of http.match('api/v1/sync/status')) request.flush(withRebuild({ running: true }));
      for (const request of http.match((r) => r.url === 'api/v1/sync/runs')) request.flush(syncRuns);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    expect(add).not.toHaveBeenCalledWith(expect.objectContaining({ detail: 'Tâche terminée.' }));
    expect(element.querySelector('p-message .p-message-icon')?.classList).toContain('animate-spin');
    // Relecture suivante : la tâche est finie.
    fixture.componentInstance['status'].reload();
    TestBed.tick();
    http.expectOne('api/v1/sync/status').flush(withRebuild({ running: false, lastRunAt: '2026-12-04T10:00:00.000Z', lastStatus: 'success' }));
    await fixture.whenStable();
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success', summary: 'Reconstruction des statistiques', detail: 'Tâche terminée.' }));
  });

  it('alerte en tête de l’onglet après un échec, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(SyncSettings);
    const failed = { jobs: [syncJob({ lastStatus: 'failed' }), syncJob({ name: 'stats_rebuild', label: 'Reconstruction des statistiques', enabled: false })] };
    TestBed.tick();
    for (const request of http.match('api/v1/sync/status')) request.flush(failed);
    for (const request of http.match((r) => r.url === 'api/v1/sync/runs')) request.flush(syncRuns);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('p-message')?.textContent).toContain('Dernière exécution en échec : Catalogue : nouveautés et modifications');
    expect(element.querySelector('.p-card-title')?.textContent).toContain('1 active sur 2');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('signale une tâche déjà en cours', async () => {
    const { fixture, element } = await render();
    element.querySelector<HTMLButtonElement>('button[aria-label="Lancer maintenant la tâche « Reconstruction des statistiques »"]')!.click();
    TestBed.tick();
    http
      .expectOne((r) => r.method === 'POST')
      .flush({ error: { code: 'CONFLICT', message: 'Cette tâche est déjà en cours ou en attente.' } }, { status: 409, statusText: 'Conflict' });
    await answer(fixture);
    expect(element.textContent).toContain('Reconstruction des statistiques : déjà en cours ou en attente.');
  });

  it('met en forme les intervalles et les durées', () => {
    expect(formatInterval(15)).toBe('15 min');
    expect(formatInterval(90)).toBe('1 h 30 min');
    expect(formatInterval(120)).toBe('2 h');
    expect(formatInterval(1440)).toBe('1 jour');
    expect(everyLabel(60)).toBe('Toutes les heures');
    expect(everyLabel(1440)).toBe('Tous les jours');
    expect(everyLabel(10080)).toBe('Tous les 7 jours');
    expect(everyLabel(30)).toBe('Toutes les 30 min');
    expect(runDuration({ startedAt: '2026-11-24T09:00:00Z', finishedAt: null })).toBe('—');
    expect(runDuration({ startedAt: '2026-11-24T09:00:00Z', finishedAt: '2026-11-24T09:00:00.400Z' })).toBe('moins d’1 s');
  });

  it('propose les intervalles compris dans les bornes, plus la valeur actuelle', () => {
    expect(intervalOptions({ intervalMinutes: 45, intervalBounds: { min: 30, max: 120 } }).map((option) => option.value)).toEqual([30, 45, 60, 120]);
  });
});
