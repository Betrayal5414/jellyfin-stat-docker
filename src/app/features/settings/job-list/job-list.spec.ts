import { TestBed } from '@angular/core/testing';
import type { SyncJobDto } from '@contracts';
import type { JobChange } from '../../../interfaces/job-change';
import { syncJob, syncStatus } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { runMoment } from '../sync-runs';
import { JobList } from './job-list';

describe('tâches planifiées sur téléphone', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [JobList], providers: [...provideTestOptimus()] }));

  async function render(jobs: readonly SyncJobDto[] = syncStatus.jobs) {
    const fixture = TestBed.createComponent(JobList);
    fixture.componentRef.setInput('jobs', jobs);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const open = async (index: number) => {
      element.querySelectorAll<HTMLButtonElement>('h3 button')[index]!.click();
      await fixture.whenStable();
    };
    return { fixture, element, open };
  }

  it('montre une ligne par tâche, réglages repliés, sans violation AXE', async () => {
    const { element } = await render();
    const rows = [...element.querySelectorAll('h3')].map((row) => row.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Catalogue : nouveautés et modifications');
    expect(rows[0]).toContain('Prochaine : ');
    expect(element.querySelector('p-select, p-toggleswitch')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('écrit l’état d’une tâche en cours, en attente, suspendue ou en échec', async () => {
    const { element } = await render([
      syncJob({ running: true, lastStatus: 'failed' }),
      syncJob({ name: 'catalog_full', queued: true }),
      syncJob({ name: 'activity_reconcile', enabled: false }),
      syncJob({ name: 'stats_rebuild', lastStatus: 'failed' }),
    ]);
    const rows = [...element.querySelectorAll('h3')].map((row) => row.textContent);
    expect(rows[0]).toContain('En cours');
    expect(rows[0]).not.toContain('Échec');
    expect(rows[1]).toContain('En attente');
    expect(rows[2]).toContain('Suspendue');
    expect(rows[3]).toContain('Échec');
    const launch = [...element.querySelectorAll<HTMLButtonElement>('p-button button')].map((button) => button.disabled);
    expect(launch).toEqual([true, true, false, false]);
  });

  it('déplie une tâche à la fois, sans violation AXE', async () => {
    const { element, open } = await render();
    await open(0);
    expect(element.textContent).toContain('Ajoute les nouveautés');
    expect(element.querySelectorAll('p-select')).toHaveLength(1);
    expect(await axeViolations(element)).toEqual([]);
    await open(1);
    expect(element.textContent).not.toContain('Ajoute les nouveautés');
    expect(element.textContent).toContain('Recalcule toutes les statistiques');
    expect([...element.querySelectorAll('h3 button')].map((button) => button.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
    await open(1);
    expect(element.querySelector('p-select')).toBeNull();
  });

  it('demande le lancement ou le changement d’une tâche', async () => {
    const { fixture, element, open } = await render();
    const launched: SyncJobDto[] = [];
    const changed: JobChange[] = [];
    fixture.componentInstance.launched.subscribe((job) => launched.push(job));
    fixture.componentInstance.changed.subscribe((change) => changed.push(change));
    element.querySelector<HTMLButtonElement>('button[aria-label="Lancer maintenant la tâche « Reconstruction des statistiques »"]')!.click();
    expect(launched.map((job) => job.name)).toEqual(['stats_rebuild']);
    await open(0);
    element.querySelector<HTMLInputElement>('#active-catalog_recent')!.click();
    expect(changed).toEqual([{ job: syncStatus.jobs[0], patch: { enabled: false } }]);
  });

  it('écrit l’heure seule pour aujourd’hui, avec la date sinon', () => {
    vi.useFakeTimers({ now: new Date('2026-12-17T10:00:00'), toFake: ['Date'] });
    expect(runMoment('2026-12-17T14:23:00', 'en-US')).toBe('14:23');
    expect(runMoment('2026-12-18T04:00:00', 'en-US')).toBe('18/12 à 04:00');
    vi.useRealTimers();
  });
});
