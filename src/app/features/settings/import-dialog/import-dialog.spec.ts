import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { ImportListResponse } from '@contracts';
import { importList, importReport } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { SettingsApi } from '../settings-api';
import { ImportDialog, PENDING_IMPORT_KEY } from './import-dialog';

const SHA = 'a'.repeat(64);
const file = new File(['{"type":"table","table":"jf_users"}\n'], 'jellystat.jsonl');
const idle: ImportListResponse = { items: [], current: null };
const running: ImportListResponse = { items: [], current: { mode: 'dry_run', sha256: SHA, fileName: 'jellystat.jsonl', linesRead: 8000, totalLines: 16000, startedAt: '2026-11-24T10:00:00.000Z' } };

describe('boîte de dialogue d’import Jellystat', () => {
  let http: HttpTestingController;
  let api: SettingsApi;
  let releaseUpload: (value: { accepted: true; sha256: string }) => void;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ImportDialog],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(SettingsApi);
    vi.spyOn(api, 'compress').mockImplementation(async (_file, onProgress) => {
      onProgress?.(1);
      return new Blob(['gz']);
    });
    vi.spyOn(api, 'uploadJellystat').mockImplementation(
      (_body, _name, onProgress) =>
        new Promise((resolve) => {
          onProgress?.(0.5);
          releaseUpload = resolve;
        }),
    );
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
  const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
  const normalize = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ');

  /** Répond à toutes les lectures de la liste en attente (reprise à l'ouverture, contrôle avant envoi). */
  async function answerLists(list: ImportListResponse = idle): Promise<void> {
    await tick();
    for (const request of http.match('api/v1/imports')) request.flush(list);
    await tick();
  }

  async function open(): Promise<ComponentFixture<ImportDialog>> {
    const fixture = TestBed.createComponent(ImportDialog);
    fixture.componentRef.setInput('file', file);
    await fixture.whenStable();
    await answerLists();
    fixture.detectChanges();
    return fixture;
  }

  /** Crée la boîte sans fichier, comme après un rafraîchissement de la page, et répond à sa reprise. */
  async function reopen(list: ImportListResponse): Promise<ComponentFixture<ImportDialog>> {
    const fixture = TestBed.createComponent(ImportDialog);
    await fixture.whenStable();
    await answerLists(list);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  const buttons = () => [...dialog()!.querySelectorAll<HTMLButtonElement>('button')];
  /** L'événement `beforeunload` est-il retenu (le navigateur demande confirmation) ? */
  const unloadBlocked = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  async function toSimulation(fixture: ComponentFixture<ImportDialog>): Promise<void> {
    releaseUpload({ accepted: true, sha256: SHA });
    await tick();
    TestBed.tick();
    http.expectOne('api/v1/imports').flush(running);
    await tick();
    fixture.detectChanges();
  }

  async function toReady(fixture: ComponentFixture<ImportDialog>): Promise<void> {
    await toSimulation(fixture);
    await finishSimulation(fixture);
  }

  async function finishSimulation(fixture: ComponentFixture<ImportDialog>): Promise<void> {
    await tick(1050);
    TestBed.tick();
    http.expectOne('api/v1/imports').flush({ ...importList, current: null, items: [{ ...importList.items[0]!, report: importReport({ file: { name: 'jellystat.jsonl', sha256: SHA, previousApplies: 0 } }) }] });
    await tick();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it('s’ouvre sur le fichier choisi et montre la progression de l’envoi', async () => {
    const fixture = await open();
    expect(dialog()?.textContent).toContain('jellystat.jsonl');
    expect(normalize(dialog()?.textContent)).toContain('Envoi (en cours)');
    expect(dialog()?.querySelector('.p-stepper')?.getAttribute('role')).toBe('group');
    expect(dialog()?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('50');
    expect(normalize(dialog()?.textContent)).toContain('50 %');
    await toSimulation(fixture);
    expect(normalize(dialog()?.textContent)).toContain('8 000 lignes sur 16 000');
    expect(dialog()?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('50');
    fixture.componentRef.setInput('file', null);
    await fixture.whenStable();
  });

  /** Clique sur « Importer » et fournit l'import réel en cours. */
  async function toImporting(fixture: ComponentFixture<ImportDialog>): Promise<void> {
    [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Importer'))!.click();
    await tick();
    TestBed.tick();
    http.expectOne('api/v1/imports').flush({ items: importList.items, current: { mode: 'apply', sha256: SHA, fileName: 'jellystat.jsonl', linesRead: 4000, totalLines: 16000, startedAt: '2026-11-24T10:01:00.000Z' } });
    await tick();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  /** Termine l'import réel avec le statut donné. */
  async function finishImport(fixture: ComponentFixture<ImportDialog>, status: 'success' | 'failed'): Promise<void> {
    await tick(1050);
    TestBed.tick();
    const applied = { ...importList.items[0]!, id: 3, mode: 'apply' as const, status, canApply: false, report: importReport({ runId: 3, mode: 'apply' }) };
    http.expectOne('api/v1/imports').flush({ current: null, items: [applied, ...importList.items] });
    await tick();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  const stepTexts = () => [...dialog()!.querySelectorAll('.p-step-title')].map((step) => normalize(step.textContent).trim());

  it('suit les étapes dans le stepper, de la simulation à la fin de l’import, sans violation AXE', async () => {
    const fixture = await open();
    const imported = vi.fn();
    fixture.componentInstance.imported.subscribe(imported);
    expect(stepTexts()).toEqual(['Compression (terminé)', 'Envoi (en cours)', 'Simulation (à venir)', 'Vérification (à venir)', 'Import (à venir)']);

    await toReady(fixture);
    expect(stepTexts()[3]).toBe('Vérification (en cours)');
    expect(normalize(dialog()?.textContent)).toContain('Simulation terminée : 4 290 lectures à importer sur 4 294');
    expect(await axeViolations(dialog()!)).toEqual([]);

    const apply = vi.spyOn(api, 'applyImport').mockResolvedValue({ accepted: true });
    await toImporting(fixture);
    expect(apply).toHaveBeenCalledWith(2);
    expect(imported).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.file()).not.toBeNull();
    expect(stepTexts()).toEqual(['Compression (terminé)', 'Envoi (terminé)', 'Simulation (terminé)', 'Vérification (terminé)', 'Import (en cours)']);
    expect(normalize(dialog()?.textContent)).toContain('Import : 4 000 lignes sur 16 000');
    expect(normalize(dialog()?.textContent)).toContain('Le travail se poursuit sur le serveur');
    expect(dialog()?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('25');
    expect(await axeViolations(dialog()!)).toEqual([]);

    await finishImport(fixture, 'success');
    expect(imported).toHaveBeenCalledTimes(2);
    expect(stepTexts()[4]).toBe('Import (terminé)');
    expect(dialog()?.querySelector('[role="progressbar"]')).toBeNull();
    expect(normalize(dialog()?.textContent)).toContain('Import terminé : 4 290 lectures importées sur 4 294');
    [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Fermer'))!.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.file()).toBeNull();
  });

  it('annonce un import réussi et nomme son dernier bouton comme demandé (assistant : « Terminer »)', async () => {
    const fixture = await open();
    fixture.componentRef.setInput('doneLabel', 'Terminer');
    const succeeded = vi.fn();
    fixture.componentInstance.succeeded.subscribe(succeeded);
    await toReady(fixture);
    vi.spyOn(api, 'applyImport').mockResolvedValue({ accepted: true });
    await toImporting(fixture);
    expect(succeeded).not.toHaveBeenCalled();
    await finishImport(fixture, 'success');
    expect(succeeded).toHaveBeenCalledTimes(1);
    const labels = [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].map((button) => button.textContent?.trim());
    expect(labels).toContain('Terminer');
    expect(labels).not.toContain('Fermer');
    fixture.componentRef.setInput('file', null);
    await fixture.whenStable();
  });

  it('signale un import en échec dans le stepper', async () => {
    const fixture = await open();
    const succeeded = vi.fn();
    fixture.componentInstance.succeeded.subscribe(succeeded);
    await toReady(fixture);
    vi.spyOn(api, 'applyImport').mockResolvedValue({ accepted: true });
    await toImporting(fixture);
    await finishImport(fixture, 'failed');
    expect(succeeded).not.toHaveBeenCalled();
    expect(stepTexts()[4]).toBe('Import (en échec)');
    expect(dialog()?.textContent).toContain('L’import a échoué');
    fixture.componentRef.setInput('file', null);
    await fixture.whenStable();
  });

  it('ne peut être quittée ni fermée tant qu’une étape tourne', async () => {
    const fixture = await open();
    // Envoi : ni croix, ni bouton, et le navigateur demande confirmation avant de quitter la page.
    expect(dialog()?.querySelector('.p-dialog-close-button')).toBeNull();
    expect(buttons().some((button) => button.textContent?.includes('Fermer'))).toBe(false);
    expect(normalize(dialog()?.textContent)).toContain('Gardez cette page ouverte');
    expect(unloadBlocked()).toBe(true);
    // Simulation : toujours rien pour fermer ; l'empreinte est gardée pour la reprise.
    await toSimulation(fixture);
    expect(buttons().some((button) => button.textContent?.includes('Fermer'))).toBe(false);
    expect(sessionStorage.getItem(PENDING_IMPORT_KEY)).toBe(SHA);
    expect(unloadBlocked()).toBe(true);
    // Vérification : seuls « Annuler » et « Importer », la page peut être quittée.
    await finishSimulation(fixture);
    expect(buttons().map((button) => button.textContent?.trim())).toEqual(['Annuler', 'Importer']);
    expect(unloadBlocked()).toBe(false);
    vi.spyOn(api, 'applyImport').mockResolvedValue({ accepted: true });
    await toImporting(fixture);
    expect(dialog()?.querySelector('.p-dialog-close-button')).toBeNull();
    expect(buttons().some((button) => button.textContent?.includes('Fermer'))).toBe(false);
    expect(unloadBlocked()).toBe(true);
    await finishImport(fixture, 'success');
    expect(unloadBlocked()).toBe(false);
    buttons().find((button) => button.textContent?.includes('Fermer'))!.click();
    await fixture.whenStable();
    expect(sessionStorage.getItem(PENDING_IMPORT_KEY)).toBeNull();
  });

  it('se rattache à la simulation en cours après un rafraîchissement de la page', async () => {
    const fixture = await reopen(running);
    expect(dialog()?.textContent).toContain('jellystat.jsonl');
    expect(stepTexts()[2]).toBe('Simulation (en cours)');
    await tick();
    http.expectOne('api/v1/imports').flush(running);
    await tick();
    fixture.detectChanges();
    expect(normalize(dialog()?.textContent)).toContain('8 000 lignes sur 16 000');
    await tick(1050);
    TestBed.tick();
    http.expectOne('api/v1/imports').flush({ current: null, items: [{ ...importList.items[0]!, report: importReport({ file: { name: 'jellystat.jsonl', sha256: SHA, previousApplies: 0 } }) }] });
    await tick();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(stepTexts()[3]).toBe('Vérification (en cours)');
    expect(sessionStorage.getItem(PENDING_IMPORT_KEY)).toBe(SHA);
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    buttons().find((button) => button.textContent?.includes('Annuler'))!.click();
    await fixture.whenStable();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(PENDING_IMPORT_KEY)).toBeNull();
  });

  it('se rattache à l’import réel en cours et annonce sa réussite', async () => {
    const simulation = { ...importList.items[0]!, report: importReport({ file: { name: 'jellystat.jsonl', sha256: SHA, previousApplies: 0 } }) };
    const fixture = await reopen({ items: [simulation], current: { mode: 'apply', sha256: SHA, fileName: 'jellystat.jsonl', linesRead: 4000, totalLines: 16000, startedAt: '2026-11-24T10:01:00.000Z' } });
    const succeeded = vi.fn();
    const closed = vi.fn();
    fixture.componentInstance.succeeded.subscribe(succeeded);
    fixture.componentInstance.closed.subscribe(closed);
    expect(stepTexts()[4]).toBe('Import (en cours)');
    expect(normalize(dialog()?.textContent)).toContain('Simulation vérifiée : 4 290 lectures à importer sur 4 294');
    expect(unloadBlocked()).toBe(true);
    await tick();
    TestBed.tick();
    const applied = { ...simulation, id: 3, mode: 'apply' as const, canApply: false, report: importReport({ runId: 3, mode: 'apply', file: { name: 'jellystat.jsonl', sha256: SHA, previousApplies: 0 } }) };
    http.expectOne('api/v1/imports').flush({ current: null, items: [applied, simulation] });
    await tick();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(succeeded).toHaveBeenCalledTimes(1);
    expect(stepTexts()[4]).toBe('Import (terminé)');
    buttons().find((button) => button.textContent?.includes('Fermer'))!.click();
    await fixture.whenStable();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('retrouve la vérification d’un fichier suivi dans cet onglet, et reste fermée sans rien à reprendre', async () => {
    sessionStorage.setItem(PENDING_IMPORT_KEY, SHA);
    const simulation = { ...importList.items[0]!, report: importReport({ file: { name: 'jellystat.jsonl', sha256: SHA, previousApplies: 0 } }) };
    const fixture = await reopen({ items: [simulation], current: null });
    expect(stepTexts()[3]).toBe('Vérification (en cours)');
    expect(normalize(dialog()?.textContent)).toContain('Simulation terminée');
    fixture.destroy();

    sessionStorage.clear();
    await reopen(importList);
    expect(dialog()).toBeNull();
  });

  it('signale un import que le serveur ne suit plus (redémarrage), et peut alors être fermée', async () => {
    const fixture = await reopen({ items: [], current: { mode: 'apply', sha256: SHA, fileName: 'jellystat.jsonl', linesRead: 10, totalLines: 100, startedAt: '2026-11-24T10:01:00.000Z' } });
    for (let poll = 0; poll < 3; poll += 1) {
      await tick(poll === 0 ? 0 : 1050);
      TestBed.tick();
      http.expectOne('api/v1/imports').flush(idle);
    }
    await tick();
    fixture.detectChanges();
    expect(dialog()?.textContent).toContain('Le serveur ne suit plus cet import');
    expect(buttons().some((button) => button.textContent?.includes('Fermer'))).toBe(true);
    expect(unloadBlocked()).toBe(false);
    fixture.componentRef.setInput('file', null);
  });

  it('refuse un nouveau fichier pendant un import, sans le compresser ni l’envoyer', async () => {
    const fixture = TestBed.createComponent(ImportDialog);
    await fixture.whenStable();
    await answerLists();
    fixture.componentRef.setInput('file', file);
    await fixture.whenStable();
    await answerLists(running);
    fixture.detectChanges();
    expect(api.compress).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain('Un import est déjà en cours : attendez sa fin.');
  });

  it('se ferme sur « Annuler » sans importer', async () => {
    const fixture = await open();
    await toReady(fixture);
    const apply = vi.spyOn(api, 'applyImport');
    [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Annuler'))!.click();
    await fixture.whenStable();
    expect(apply).not.toHaveBeenCalled();
    expect(fixture.componentInstance.file()).toBeNull();
  });

  it('explique un refus du serveur', async () => {
    const fixture = await open();
    const error = new HttpErrorResponse({ status: 409, error: { error: { code: 'CONFLICT', message: 'Un import est déjà en cours.' } } });
    (api.uploadJellystat as unknown as { mockRejectedValueOnce(e: unknown): void }).mockRejectedValueOnce(error);
    fixture.componentRef.setInput('file', new File(['x'], 'autre.jsonl'));
    await fixture.whenStable();
    await answerLists();
    fixture.detectChanges();
    expect(dialog()?.textContent).toContain('Un import est déjà en cours : attendez sa fin.');
    expect([...dialog()!.querySelectorAll('button')].some((button) => button.textContent?.includes('Fermer'))).toBe(true);
    fixture.componentRef.setInput('file', null);
    await fixture.whenStable();
  });
});
