import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { BackupListResponse } from '@contracts';
import { backupList } from '../../../../testing/settings-fixtures';
import { answerConfirmations, axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { BackupSettings, backupFilesText, backupSize } from './backup-settings';

const FIRST = 'jellyfin-stat-jellyfin_stat-20261124-020000';

describe('carte Sauvegardes', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [BackupSettings],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(list: BackupListResponse = backupList): Promise<{ fixture: ComponentFixture<BackupSettings>; element: HTMLElement }> {
    const fixture = TestBed.createComponent(BackupSettings);
    TestBed.tick();
    http.expectOne('api/v1/backups').flush(list);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const rows = (element: HTMLElement) => [...element.querySelectorAll<HTMLElement>('tbody tr')];
  const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];

  /** Ouvre un menu d'une ligne (« Télécharger » ou ⋮) et renvoie ses éléments. */
  async function openMenu(fixture: ComponentFixture<BackupSettings>, row: HTMLElement, which: 'Télécharger' | 'Autres actions'): Promise<HTMLElement[]> {
    const button = row.querySelector<HTMLButtonElement>(`button[aria-label^="${which}"]`)!;
    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    return menuItems();
  }

  it('présente les réglages, la prochaine sauvegarde et une ligne par sauvegarde, sans violation AXE', async () => {
    const { element } = await render();
    expect(element.textContent).toContain('Chaque nuit');
    expect(element.querySelector<HTMLInputElement>('#sauvegarde-conservation')?.value).toBe('5');
    // État en étiquette dans l'en-tête, prochaine sauvegarde en sous-titre.
    expect(element.querySelector('.p-card-title')?.textContent).toContain('Disponible');
    expect(element.querySelector('.p-card-subtitle')?.textContent).toContain('Prochaine sauvegarde');
    const [first, second] = rows(element);
    expect(rows(element)).toHaveLength(2);
    expect(first?.textContent).toContain('SQL 5,2 Mo · JSONL 4,2 Mo');
    expect(first?.textContent).toContain('9,4 Mo');
    expect(first?.textContent).not.toContain('Avant restauration');
    expect(second?.textContent).toContain('Avant restauration');
    expect(second?.textContent).toContain('SQL absent');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('calcule la taille et le détail des fichiers', () => {
    expect(backupSize({ sql: { fileName: 'a', sizeBytes: 1_000 }, jsonl: null })).toBe(1_000);
    expect(backupFilesText({ sql: null, jsonl: { fileName: 'b', sizeBytes: 2_500_000 } })).toBe('SQL absent · JSONL 2,5 Mo');
  });

  it('propose le fichier SQL ou le JSONL au téléchargement', async () => {
    const { fixture, element } = await render();
    const items = await openMenu(fixture, rows(element)[0]!, 'Télécharger');
    expect(items.map((item) => item.textContent?.trim())).toEqual(['SQL (restaurable) · 5,2 Mo', 'JSONL (lisible) · 4,2 Mo']);
    expect(items.map((item) => item.querySelector('a')?.getAttribute('href'))).toEqual([
      `api/v1/backups/${FIRST}/download?format=sql`,
      `api/v1/backups/${FIRST}/download?format=jsonl`,
    ]);
  });

  it('ne propose que le fichier présent', async () => {
    const { fixture, element } = await render();
    const items = await openMenu(fixture, rows(element)[1]!, 'Télécharger');
    expect(items.map((item) => item.textContent?.trim())).toEqual(['JSONL (lisible) · 1 Mo']);
  });

  it('ouvre la fenêtre de restauration depuis le menu ⋮ (pas sans fichier SQL)', async () => {
    const { fixture, element } = await render();
    const without = await openMenu(fixture, rows(element)[1]!, 'Autres actions');
    expect(without.find((item) => item.textContent?.includes('Restaurer'))?.getAttribute('aria-disabled')).toBe('true');
    document.body.click();
    await fixture.whenStable();

    const items = await openMenu(fixture, rows(element)[0]!, 'Autres actions');
    expect(items.map((item) => item.textContent?.trim())).toEqual(['Restaurer…', 'Supprimer']);
    items[0]!.querySelector('a')!.click();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('Restaurer cette sauvegarde ?');
    expect(document.body.textContent).toContain('jellyfin_stat');
  });

  it('supprime une sauvegarde après confirmation, puis recharge la liste', async () => {
    answerConfirmations(true);
    const { fixture, element } = await render();
    const items = await openMenu(fixture, rows(element)[0]!, 'Autres actions');
    items[1]!.querySelector('a')!.click();
    await tick();
    http.expectOne((r) => r.method === 'DELETE' && r.url === `api/v1/backups/${FIRST}`).flush(null, { status: 204, statusText: 'No Content' });
    await tick();
    TestBed.tick();
    http.expectOne('api/v1/backups').flush(backupList);
    await fixture.whenStable();
  });

  it('ne supprime rien si la suppression est annulée', async () => {
    answerConfirmations(false);
    const { fixture, element } = await render();
    const items = await openMenu(fixture, rows(element)[0]!, 'Autres actions');
    items[1]!.querySelector('a')!.click();
    await tick();
    http.expectNone((r) => r.method === 'DELETE');
  });

  it('signale une sauvegarde prise avant une migration', async () => {
    const id = 'jellyfin-stat-jellyfin_stat-20261222-140000-avant-migration';
    const { element } = await render({
      ...backupList,
      items: [
        { id, createdAt: '2026-12-22T14:00:00.000Z', beforeRestore: false, imported: false, beforeMigration: true, sql: { fileName: `${id}.sql.gz`, sizeBytes: 1_048_576 }, jsonl: null },
      ],
    });
    expect(element.textContent).toContain('Avant migration');
  });

  it('signale le dernier échec de sauvegarde et une restauration en échec', async () => {
    const { element } = await render({
      ...backupList,
      lastFailure: { createdAt: '2026-11-25T02:00:00.000Z', error: 'outil introuvable : « mariadb-dump »' },
      restore: {
        state: 'failed',
        step: 'rollback',
        backupCreatedAt: '2026-11-24T02:00:00.000Z',
        startedAt: '2026-11-25T10:00:00.000Z',
        finishedAt: '2026-11-25T10:00:05.000Z',
        rolledBack: true,
        error: 'mariadb a échoué (code 1)',
        safetyBackupId: 'jellyfin-stat-jellyfin_stat-20261125-100000-avant-restauration',
      },
    });
    expect(element.textContent).toContain('a échoué.');
    expect(element.textContent).toContain('outil introuvable');
    expect(element.textContent).toContain('mariadb a échoué (code 1)');
    expect(element.textContent).toContain('La base a été remise dans son état d’avant la restauration.');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('traduit l’erreur connue d’une restauration', async () => {
    const { element } = await render({
      ...backupList,
      restore: {
        state: 'failed',
        step: 'safety_backup',
        backupCreatedAt: '2026-11-24T02:00:00.000Z',
        startedAt: '2026-11-25T10:00:00.000Z',
        finishedAt: '2026-11-25T10:00:05.000Z',
        rolledBack: false,
        error: 'Safety backup failed, restore abandoned: disk full',
        errorKey: 'restore.safetyBackupFailed',
        errorParams: { reason: 'disk full' },
        safetyBackupId: null,
      },
    });
    expect(element.textContent).toContain('Échec de la sauvegarde de sécurité, restauration abandonnée : disk full');
  });

  it('enregistre la conservation et l’heure', async () => {
    const { fixture, element } = await render();
    const component = fixture.componentInstance as unknown as { form: { controls: { retention: { setValue(v: number): void; markAsDirty(): void }; hour: { setValue(v: number): void } } } };
    component.form.controls.retention.setValue(10);
    component.form.controls.retention.markAsDirty();
    component.form.controls.hour.setValue(2);
    element.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await tick();
    const settings = http.expectOne((r) => r.method === 'PUT' && r.url === 'api/v1/settings/backups');
    expect(settings.request.body).toEqual({ frequency: 'daily', retention: 10 });
    settings.flush({ settings: { frequency: 'daily', retention: 10 } });
    await tick();
    const job = http.expectOne((r) => r.method === 'PATCH' && r.url === 'api/v1/sync/jobs/backup');
    expect(job.request.body).toEqual({ dailyHour: 2 });
    job.flush({ job: { ...backupList.job, dailyHour: 2 } });
    await tick();
    TestBed.tick();
    http.expectOne('api/v1/backups').flush(backupList);
    await fixture.whenStable();
  });

  it('lance une sauvegarde à la demande et signale une sauvegarde déjà en cours', async () => {
    const { fixture, element } = await render();
    const button = () => [...element.querySelectorAll<HTMLButtonElement>('button')].find((entry) => entry.textContent?.includes('Sauvegarder maintenant'))!;
    button().click();
    await tick();
    http.expectOne((r) => r.method === 'POST' && r.url === 'api/v1/backups').flush({ error: { code: 'CONFLICT', message: 'déjà' } }, { status: 409, statusText: 'Conflict' });
    await tick();
    TestBed.tick();
    http.expectOne('api/v1/backups').flush(backupList);
    await fixture.whenStable();
    expect(element.textContent).toContain('Une sauvegarde est déjà en cours ou en attente.');
  });

  it('sur téléphone, une liste dont le menu ⋮ réunit téléchargements et actions, sans violation AXE', async () => {
    stubPhone(true);
    try {
      const { fixture, element } = await render();
      expect(element.querySelector('p-table')).toBeNull();
      const lines = [...element.querySelectorAll<HTMLElement>('li')];
      expect(lines).toHaveLength(2);
      expect(lines[0]?.textContent).toContain('9,4 Mo · SQL 5,2 Mo · JSONL 4,2 Mo');
      expect(lines[1]?.textContent).toContain('Avant restauration');
      expect(await axeViolations(element)).toEqual([]);

      const button = lines[0]!.querySelector<HTMLButtonElement>('button[aria-label^="Actions"]')!;
      button.click();
      await fixture.whenStable();
      expect(button.getAttribute('aria-expanded')).toBe('true');
      expect(menuItems().map((item) => item.textContent?.trim())).toEqual(['Télécharger en SQL · 5,2 Mo', 'Télécharger en JSONL · 4,2 Mo', 'Restaurer…', 'Supprimer']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
