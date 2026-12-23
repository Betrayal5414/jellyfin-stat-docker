import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { MaintenanceStatusDto, RestoreStatusDto } from '@contracts';
import { backupList } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { AuthService } from '../../../core/auth/auth.service';
import { RestoreDialog } from './restore-dialog';

const BACKUP = backupList.items[0]!;
const status = (overrides: Partial<RestoreStatusDto>): RestoreStatusDto => ({
  state: 'running',
  step: 'safety_backup',
  backupCreatedAt: BACKUP.createdAt,
  startedAt: '2026-11-25T10:00:00.000Z',
  finishedAt: null,
  rolledBack: false,
  ...overrides,
});

describe('fenêtre de restauration', () => {
  let http: HttpTestingController;
  let restored: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    restored = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
      imports: [RestoreDialog],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus(), { provide: AuthService, useValue: { restored, sessionExpired: vi.fn() } }],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(): Promise<{ fixture: ComponentFixture<RestoreDialog>; poll: () => Promise<void> }> {
    const fixture = TestBed.createComponent(RestoreDialog);
    fixture.componentRef.setInput('databaseName', 'jellyfin_stat');
    fixture.componentRef.setInput('backup', BACKUP);
    await fixture.whenStable();
    const poll = () => (fixture.componentInstance as unknown as { poll(): Promise<void> }).poll();
    return { fixture, poll };
  }

  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const restoreButton = () => [...dialog().querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Restaurer'))!;
  /** Étapes affichées, avec leur état lu par les lecteurs d'écran. */
  const steps = () => [...dialog().querySelectorAll('ol li')].map((item) => item.textContent?.replace(/\s+/g, ' ').trim());
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  function type(value: string): void {
    const input = dialog().querySelector<HTMLInputElement>('#restauration-confirmation')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  async function start(fixture: ComponentFixture<RestoreDialog>): Promise<void> {
    type('jellyfin_stat');
    await fixture.whenStable();
    restoreButton().click();
    await tick();
    const request = http.expectOne((r) => r.method === 'POST' && r.url === `api/v1/backups/${BACKUP.id}/restore`);
    expect(request.request.body).toEqual({ confirm: 'jellyfin_stat' });
    request.flush({ accepted: true }, { status: 202, statusText: 'Accepted' });
    await tick();
    await fixture.whenStable();
  }

  async function answer(fixture: ComponentFixture<RestoreDialog>, poll: () => Promise<void>, body: MaintenanceStatusDto): Promise<void> {
    const pending = poll();
    http.expectOne('api/v1/maintenance').flush(body);
    await pending;
    await fixture.whenStable();
  }

  it('explique ce qui va se passer et n’active « Restaurer » qu’avec le nom de la base, sans violation AXE', async () => {
    const { fixture } = await render();
    expect(dialog().textContent).toContain('Les lectures enregistrées depuis cette date seront perdues.');
    expect(dialog().textContent).toContain('jellyfin_stat');
    expect(restoreButton().disabled).toBe(true);
    type('jellyfin');
    await fixture.whenStable();
    expect(restoreButton().disabled).toBe(true);
    type('jellyfin_stat');
    await fixture.whenStable();
    expect(restoreButton().disabled).toBe(false);
    expect(await axeViolations(dialog())).toEqual([]);
  });

  it('suit les étapes, puis renvoie à la connexion une fois la base restaurée', async () => {
    const { fixture, poll } = await render();
    await start(fixture);
    expect(dialog().textContent).toContain('Restauration en cours');
    expect(dialog().querySelector('button[aria-label="Fermer"]')).toBeNull();
    await answer(fixture, poll, { active: true, restore: status({ step: 'migrate' }) });
    expect(steps()).toEqual([
      'Sauvegarde de sécurité : terminé',
      'Restauration de la base : terminé',
      'Mise à jour de la structure : en cours',
      'Reconstruction des statistiques : à venir',
    ]);
    expect(dialog().querySelector('ol li .ti-loader-2')).not.toBeNull();
    expect(await axeViolations(dialog())).toEqual([]);
    await answer(fixture, poll, { active: false, restore: status({ state: 'succeeded', step: null }) });
    expect(restored).toHaveBeenCalledWith(BACKUP.createdAt);
    expect(fixture.componentInstance.backup()).toBeNull();
  });

  it('se ferme et prévient la carte quand la restauration échoue', async () => {
    const { fixture, poll } = await render();
    const finished = vi.fn();
    fixture.componentInstance.finished.subscribe(finished);
    await start(fixture);
    await answer(fixture, poll, { active: true, restore: status({ step: 'restore' }) });
    await answer(fixture, poll, { active: true, restore: status({ step: 'rollback' }) });
    expect(steps()).toEqual([
      'Sauvegarde de sécurité : terminé',
      'Restauration de la base : en échec',
      'Mise à jour de la structure : à venir',
      'Reconstruction des statistiques : à venir',
      'Retour à l’état d’avant la restauration : en cours',
    ]);
    await answer(fixture, poll, { active: false, restore: status({ state: 'failed', step: 'rollback', rolledBack: true }) });
    expect(finished).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.backup()).toBeNull();
    expect(restored).not.toHaveBeenCalled();
  });

  it('affiche le refus du serveur sans lancer le suivi', async () => {
    const { fixture } = await render();
    type('jellyfin_stat');
    await fixture.whenStable();
    restoreButton().click();
    await tick();
    http
      .expectOne((r) => r.method === 'POST')
      .flush({ error: { code: 'CONFLICT', message: 'Une sauvegarde est en cours : attendez sa fin.' } }, { status: 409, statusText: 'Conflict' });
    await tick();
    await fixture.whenStable();
    expect(dialog().textContent).toContain('Une sauvegarde est en cours : attendez sa fin.');
    expect(dialog().textContent).toContain('Restaurer cette sauvegarde ?');
  });
});
