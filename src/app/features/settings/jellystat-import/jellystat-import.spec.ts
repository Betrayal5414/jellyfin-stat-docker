import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { ImportRunDto } from '@contracts';
import { SettingsApi } from '../settings-api';
import { importList, importReport } from '../../../../testing/settings-fixtures';
import { answerConfirmations, axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { JellystatImport, importRunsToDelete, visibleImports } from './jellystat-import';

describe('carte Imports Jellystat', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [JellystatImport], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(list = importList): Promise<{ fixture: ComponentFixture<JellystatImport>; element: HTMLElement }> {
    const fixture = TestBed.createComponent(JellystatImport);
    TestBed.tick();
    // Liste de la carte, puis celle de la boîte d'import (reprise d'un import en cours).
    for (const request of http.match('api/v1/imports')) request.flush(list);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  /** Répond aux lectures de la liste faites par la boîte d'import (suivi d'un import repris, contrôle avant envoi). */
  async function answerDialog(): Promise<void> {
    await tick();
    for (const request of http.match('api/v1/imports')) request.flush({ ...importList, current: null });
    await tick();
  }
  const lines = (element: HTMLElement) => [...element.querySelectorAll<HTMLElement>('p-card ul > li')];
  /** Ouvre le menu ⋮ d'une ligne et renvoie ses éléments. */
  async function openMenu(fixture: ComponentFixture<unknown>, line: HTMLElement): Promise<HTMLElement[]> {
    line.querySelector<HTMLButtonElement>('button[aria-label^="Actions"]')!.click();
    await fixture.whenStable();
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  }
  const choose = (item: HTMLElement) => (item.querySelector<HTMLElement>('a, .p-menu-item-link, div') ?? item).click();
  const normalize = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ');

  it('propose le choix du fichier avec p-fileupload et liste les imports, sans violation AXE', async () => {
    const { element } = await render();
    const uploader = element.querySelector('p-fileupload');
    expect(uploader).not.toBeNull();
    expect(uploader?.textContent).toContain('Choisir l’export Jellystat');
    expect(uploader?.querySelector('input[type="file"]')?.getAttribute('accept')).toContain('.jsonl');
    // Une liste sur tous les écrans : la carte n'occupe que la moitié de la page sur ordinateur.
    expect(element.querySelector('p-table')).toBeNull();
    const rows = lines(element);
    expect(rows).toHaveLength(2);
    expect(normalize(rows[0]?.textContent)).toContain('4 290 lectures à importer sur 4 294 · 6 anomalies');
    // Échec sans rapport : rien à déplier.
    expect(rows[1]?.textContent).toContain('Échec');
    expect(rows[1]?.querySelector('button[aria-label*="rapport"]')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('ouvre la boîte de dialogue dès qu’un fichier est choisi', async () => {
    const { fixture } = await render();
    const component = fixture.componentInstance as unknown as { choose(event: { files: File[] }, uploader: { clear(): void }): void; dialogFile(): File | null };
    const clear = vi.fn();
    const file = new File(['x'], 'jellystat.jsonl');
    component.choose({ files: [file] }, { clear });
    expect(clear).toHaveBeenCalled();
    expect(component.dialogFile()).toBe(file);
  });

  it('affiche une barre de progression pendant un import, sans violation AXE', async () => {
    const { element } = await render({ ...importList, current: { mode: 'apply', sha256: 'a'.repeat(64), fileName: 'jellystat.jsonl', linesRead: 4000, totalLines: 16000, startedAt: '2026-11-24T10:00:00.000Z' } });
    expect(element.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('25');
    expect(normalize(element.textContent)).toContain('Import de jellystat.jsonl en cours : 4 000 lignes sur 16 000');
    expect(await axeViolations(element)).toEqual([]);
    await answerDialog();
  });

  it('masque cette barre tant que la boîte de dialogue est ouverte', async () => {
    vi.spyOn(TestBed.inject(SettingsApi), 'compress').mockReturnValue(new Promise(() => undefined));
    const { fixture, element } = await render({ ...importList, current: { mode: 'apply', sha256: 'a'.repeat(64), fileName: 'jellystat.jsonl', linesRead: 4000, totalLines: 16000, startedAt: '2026-11-24T10:00:00.000Z' } });
    const component = fixture.componentInstance as unknown as { dialogFile: WritableSignal<File | null> };
    component.dialogFile.set(new File(['x'], 'jellystat.jsonl'));
    await fixture.whenStable();
    await answerDialog();
    expect(element.querySelector('.running')).toBeNull();
    component.dialogFile.set(null);
    await fixture.whenStable();
    expect(normalize(element.querySelector('.running')?.textContent)).toContain('Import de jellystat.jsonl en cours');
  });

  it('lance l’import réel d’une simulation depuis la liste', async () => {
    const { fixture, element } = await render();
    const items = await openMenu(fixture, lines(element)[0]!);
    expect(items.map((item) => item.textContent?.trim())).toEqual(['Importer', 'Retirer de la liste']);
    choose(items[0]!);
    await tick();
    http.expectOne((r) => r.method === 'POST' && r.url === 'api/v1/imports/2/apply').flush({ accepted: true }, { status: 202, statusText: 'Accepted' });
    await tick();
    TestBed.tick();
    http.expectOne('api/v1/imports').flush(importList);
    await fixture.whenStable();
  });

  it('n’affiche qu’une ligne par fichier importé', () => {
    const run = (id: number, mode: ImportRunDto['mode'], status: ImportRunDto['status'], sha: string): ImportRunDto => ({
      id, source: 'jellystat_jsonl', fileName: `${sha}.jsonl`, mode, status, startedAt: '2026-11-24T10:00:00.000Z', finishedAt: null,
      report: importReport({ mode, file: { name: `${sha}.jsonl`, sha256: sha.repeat(64), previousApplies: 0 } }), canApply: false,
    });
    const items = [
      run(6, 'dry_run', 'success', 'd'), // simulation en attente d'import : gardée
      run(5, 'apply', 'success', 'a'),
      run(4, 'dry_run', 'success', 'a'), // suivie d'un import réussi : masquée
      run(3, 'apply', 'failed', 'b'),
      run(2, 'dry_run', 'success', 'b'), // import en échec : gardée
      run(1, 'dry_run', 'success', 'a'), // ancienne simulation du même fichier : masquée
    ];
    expect(visibleImports(items).map((item) => item.id)).toEqual([6, 5, 3, 2]);
    // Une nouvelle simulation d'un fichier déjà importé reste visible.
    expect(visibleImports([run(7, 'dry_run', 'success', 'a'), ...items]).map((item) => item.id)).toEqual([7, 6, 5, 3, 2]);
  });

  it('retire avec un import réussi les simulations du même fichier qu’il masque', () => {
    const run = (id: number, mode: ImportRunDto['mode'], status: ImportRunDto['status'], sha: string): ImportRunDto => ({
      id, source: 'jellystat_jsonl', fileName: `${sha}.jsonl`, mode, status, startedAt: '2026-11-24T10:00:00.000Z', finishedAt: null,
      report: importReport({ mode, file: { name: `${sha}.jsonl`, sha256: sha.repeat(64), previousApplies: 0 } }), canApply: false,
    });
    const items = [
      run(7, 'apply', 'success', 'a'),
      run(6, 'dry_run', 'success', 'a'),
      run(5, 'dry_run', 'success', 'b'),
      run(4, 'apply', 'success', 'a'),
      run(3, 'dry_run', 'success', 'a'),
      run(2, 'dry_run', 'success', 'a'),
    ];
    expect(importRunsToDelete(items[0]!, items)).toEqual([6, 7]);
    expect(importRunsToDelete(items[3]!, items)).toEqual([3, 2, 4]);
    // Une simulation, ou un import en échec : la ligne seule.
    expect(importRunsToDelete(items[2]!, items)).toEqual([5]);
    expect(importRunsToDelete(run(8, 'apply', 'failed', 'a'), items)).toEqual([8]);
  });

  it('retire un import de la liste après confirmation', async () => {
    answerConfirmations(true);
    const { fixture, element } = await render();
    const items = await openMenu(fixture, lines(element)[0]!);
    choose(items.at(-1)!);
    await tick();
    http.expectOne((r) => r.method === 'DELETE' && r.url === 'api/v1/imports/2').flush(null, { status: 204, statusText: 'No Content' });
    await tick();
    TestBed.tick();
    http.expectOne('api/v1/imports').flush(importList);
    await fixture.whenStable();
  });

  it('déplie le rapport d’une simulation', async () => {
    const { fixture, element } = await render();
    element.querySelector<HTMLButtonElement>('button[aria-label^="Afficher le rapport"]')!.click();
    await fixture.whenStable();
    const report = element.querySelector('app-import-report');
    expect(report?.textContent).toContain('EPISODE_LISTED_TWICE');
    // Le rapport prend aussi la forme d'une liste : son tableau ne tiendrait pas dans la carte.
    expect(report?.querySelector('table')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });
});
