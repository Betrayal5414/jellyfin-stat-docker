import { HttpErrorResponse } from '@angular/common/http';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import type { MaintenanceStatusDto } from '@contracts';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { SetupState } from '../../../core/setup/setup-state';
import { SetupHistoryImport, historyStepIndex } from './setup-history-import';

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
    TestBed.configureTestingModule({ imports: [Host], providers: [...provideTestOptimus(), { provide: SetupState, useValue: setup }] });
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

  it('range les étapes du serveur dans celles affichées', () => {
    expect(historyStepIndex('safety_backup')).toBe(2);
    expect(historyStepIndex('restore')).toBe(2);
    expect(historyStepIndex('migrate')).toBe(2);
    expect(historyStepIndex('stats')).toBe(3);
  });
});
