import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import type { MaintenanceStatusDto } from '@contracts';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { SetupState } from '../../../core/setup/setup-state';
import { ImportDialog } from '../../settings/import-dialog/import-dialog';
import { SettingsApi } from '../../settings/settings-api';
import { SetupHistoryImport, historyFileKind, historyStepIndex } from './setup-history-import';

@Component({
  imports: [SetupHistoryImport],
  template: `<main><h1>Assistant</h1><app-setup-history-import (done)="done.set(true)" /></main>`,
})
class Host {
  done = signal(false);
}

/** Accès aux membres protégés du composant (le choix passe sinon par la fenêtre du navigateur). */
interface Internals {
  file: ReturnType<typeof signal<File | null>>;
  start(): Promise<void>;
  poll(): Promise<void>;
  jellystatSucceeded(): void;
  dialogClosed(): void;
}

const RUNNING: MaintenanceStatusDto = {
  active: true,
  restore: { state: 'running', step: 'stats', backupCreatedAt: '2026-12-02T10:00:00.000Z', startedAt: '2026-12-02T10:00:00.000Z', finishedAt: null, rolledBack: false },
};

describe('assistant : reprise de l’historique d’une autre installation', () => {
  let setup: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    setup = {
      startHistoryImport: vi.fn().mockResolvedValue(undefined),
      maintenance: vi.fn().mockResolvedValue(RUNNING),
      historyImportStatus: vi.fn().mockResolvedValue({ pending: true, restore: null }),
      skipHistoryImport: vi.fn().mockResolvedValue(undefined),
      historyImportDone: vi.fn(),
    };
    // La boîte d'import Jellystat reste à l'étape de compression : ses étapes sont testées à part.
    const api = { compress: vi.fn(() => new Promise(() => undefined)) };
    TestBed.configureTestingModule({
      imports: [Host],
      // Lectures de la liste des imports par la boîte (reprise, contrôle avant envoi) laissées sans réponse.
      providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus(), { provide: SetupState, useValue: setup }, { provide: SettingsApi, useValue: api }],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const internals = fixture.debugElement.query(By.directive(SetupHistoryImport)).componentInstance as unknown as Internals;
    return { fixture, element: fixture.nativeElement as HTMLElement, internals };
  }

  const button = (element: HTMLElement, text: string) => [...element.querySelectorAll('button')].find((b) => b.textContent?.includes(text));

  it('propose de choisir un fichier ou de passer, sans violation AXE ; « Passer » termine l’assistant', async () => {
    const { fixture, element } = await render();
    expect(element.querySelector('h2')?.textContent).toContain('Reprendre un historique ?');
    expect(button(element, 'Importer')?.disabled).toBe(true);
    expect(await axeViolations(element)).toEqual([]);

    button(element, 'Passer')!.click();
    await fixture.whenStable();
    expect(setup['skipHistoryImport']).toHaveBeenCalled();
    expect(fixture.componentInstance.done()).toBe(true);
  });

  it('envoie le fichier, suit les étapes puis termine l’assistant', async () => {
    const { fixture, element, internals } = await render();
    internals.file.set(new File(['-- sauvegarde'], 'ancien.sql.gz'));
    await fixture.whenStable();
    expect(element.textContent).toContain('ancien.sql.gz');
    await internals.start();
    await internals.poll();
    await fixture.whenStable();
    expect(element.textContent).toContain('Calcul des statistiques');
    expect(await axeViolations(element)).toEqual([]);

    setup['maintenance']!.mockResolvedValue({ active: false, restore: { ...RUNNING.restore!, state: 'succeeded', step: null } });
    await internals.poll();
    expect(setup['historyImportDone']).toHaveBeenCalled();
    expect(fixture.componentInstance.done()).toBe(true);
  });

  it('affiche le refus du serveur et permet de réessayer', async () => {
    const refusal = { error: { code: 'RESTORE_INCOMPATIBLE', message: 'Ce fichier ne contient pas de sauvegarde de Jellyfin Stat.' } };
    setup['startHistoryImport']!.mockRejectedValue(new HttpErrorResponse({ status: 409, error: refusal }));
    const { fixture, element, internals } = await render();
    internals.file.set(new File(['x'], 'autre.sql'));
    await internals.start();
    await fixture.whenStable();
    expect(element.textContent).toContain('Ce fichier ne contient pas de sauvegarde de Jellyfin Stat.');
    expect(button(element, 'Importer')?.disabled).toBe(false);
  });

  it('explique un échec pendant le chargement : la base est revenue à son état d’avant', async () => {
    setup['historyImportStatus']!.mockResolvedValue({ pending: true, restore: { ...RUNNING.restore!, state: 'failed', error: 'Duplicate entry', safetyBackupId: null } });
    const { fixture, element, internals } = await render();
    internals.file.set(new File(['x'], 'ancien.sql.gz'));
    await internals.start();
    setup['maintenance']!.mockResolvedValue({ active: false, restore: { ...RUNNING.restore!, state: 'failed', step: 'rollback', rolledBack: true } });
    await internals.poll();
    await fixture.whenStable();
    expect(element.textContent).toContain('La reprise a échoué : Duplicate entry Rien n’a changé');
    expect(fixture.componentInstance.done()).toBe(false);
  });

  it('reconnaît le fichier à son extension', () => {
    expect(historyFileKind('ancien.SQL.GZ')).toBe('backup');
    expect(historyFileKind('ancien.sql')).toBe('backup');
    expect(historyFileKind('jellystat-export.json')).toBe('jellystat');
    expect(historyFileKind('jellystat.jsonl')).toBe('jellystat');
    expect(historyFileKind('photo.png')).toBeNull();
  });

  it('présente le nouveau texte, sans encadré d’aide, et accepte les deux formats', async () => {
    const { element } = await render();
    expect(element.textContent).toContain('Importez votre historique depuis une sauvegarde de Jellyfin Stat ou de Jellystat');
    expect(element.querySelector('p-message')).toBeNull();
    const accept = element.querySelector('input[type="file"]')?.getAttribute('accept') ?? '';
    expect(accept).toContain('.sql');
    expect(accept).toContain('.json');
  });

  it('signale le format du fichier choisi', async () => {
    const { fixture, element, internals } = await render();
    internals.file.set(new File(['x'], 'ancien.sql.gz'));
    await fixture.whenStable();
    expect(element.textContent).toContain('Sauvegarde Jellyfin Stat');
    internals.file.set(new File(['{}'], 'jellystat-export.json'));
    await fixture.whenStable();
    expect(element.textContent).toContain('Export Jellystat');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('ouvre l’import Jellystat pour un export, puis termine l’assistant une fois l’import fait et la boîte fermée', async () => {
    const { fixture, internals } = await render();
    const file = new File(['{}'], 'jellystat-export.json');
    internals.file.set(file);
    await internals.start();
    await fixture.whenStable();
    expect(setup['startHistoryImport']).not.toHaveBeenCalled();
    const dialog = fixture.debugElement.query(By.directive(ImportDialog)).componentInstance as ImportDialog;
    expect(dialog.file()).toBe(file);

    // Boîte fermée sans import : l'étape reste affichée.
    internals.dialogClosed();
    await fixture.whenStable();
    expect(dialog.file()).toBeNull();
    expect(fixture.componentInstance.done()).toBe(false);

    // Import réussi puis boîte fermée : l'assistant se termine.
    internals.jellystatSucceeded();
    internals.dialogClosed();
    await fixture.whenStable();
    expect(setup['skipHistoryImport']).toHaveBeenCalled();
    expect(fixture.componentInstance.done()).toBe(true);
  });

  it('refuse un fichier d’un autre format', async () => {
    const { fixture, element, internals } = await render();
    internals.file.set(new File(['x'], 'photo.png'));
    await internals.start();
    await fixture.whenStable();
    expect(setup['startHistoryImport']).not.toHaveBeenCalled();
    expect(element.textContent).toContain('Fichier non reconnu');
  });

  it('range les étapes du serveur dans celles affichées', () => {
    expect(historyStepIndex('safety_backup')).toBe(2);
    expect(historyStepIndex('restore')).toBe(2);
    expect(historyStepIndex('migrate')).toBe(2);
    expect(historyStepIndex('stats')).toBe(3);
  });
});
