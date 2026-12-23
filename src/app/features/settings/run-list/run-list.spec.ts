import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { SyncJobName, SyncRunDto } from '@contracts';
import { syncRuns } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { formatDay } from '../../../shared/pipes/format';
import { RunList } from './run-list';

const LABELS = new Map<SyncJobName, string>([
  ['catalog_recent', 'Catalogue : nouveautés et modifications'],
  ['stats_rebuild', 'Reconstruction des statistiques'],
]);
const [success, failed] = syncRuns.items as [SyncRunDto, SyncRunDto];

describe('journal des exécutions sur téléphone', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [RunList], providers: [...provideTestOptimus()] }));

  async function render(runs: readonly SyncRunDto[], loading = false) {
    const fixture = TestBed.createComponent(RunList);
    fixture.componentRef.setInput('runs', runs);
    fixture.componentRef.setInput('labels', LABELS);
    fixture.componentRef.setInput('perPage', 10);
    fixture.componentRef.setInput('loading', loading);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('montre tâche, durée, déclenchement et résultat, sans violation AXE', async () => {
    const { element } = await render([success, failed]);
    const lines = [...element.querySelectorAll('li')].map((line) => line.textContent);
    expect(lines[0]).toContain('Catalogue : nouveautés et modifications');
    expect(lines[0]).toContain('1 min 20 s · Planifiée');
    expect(lines[0]).toContain('réussie');
    expect(lines[1]).toContain('Échec');
    expect(lines[1]).toContain('Manuelle');
    // Étiquette réservée à ce qui n'est pas une réussite.
    expect(element.querySelectorAll('p-tag')).toHaveLength(1);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('regroupe les exécutions par jour', async () => {
    // Dates sans fuseau : heure locale, quel que soit le poste.
    const at = (id: number, startedAt: string) => ({ ...success, id, startedAt, finishedAt: null });
    const locale = TestBed.inject(LOCALE_ID);
    const { element } = await render([at(3, '2026-11-24T00:10:00'), at(2, '2026-11-23T23:50:00'), at(1, '2026-11-23T08:00:00')]);
    expect([...element.querySelectorAll('h3')].map((day) => day.textContent)).toEqual([
      formatDay('2026-11-24T12:00:00', locale),
      formatDay('2026-11-23T12:00:00', locale),
    ]);
    expect([...element.querySelectorAll('ul')].map((day) => day.querySelectorAll('li').length)).toEqual([1, 2]);
  });

  it('déplie l’erreur ou les compteurs, sans violation AXE', async () => {
    const { fixture, element } = await render([success, failed]);
    const buttons = element.querySelectorAll<HTMLButtonElement>('li button');
    expect(buttons[0]!.getAttribute('aria-expanded')).toBe('false');
    buttons.forEach((button) => button.click());
    await fixture.whenStable();
    expect(buttons[0]!.getAttribute('aria-expanded')).toBe('true');
    expect(element.querySelector('pre')?.textContent).toContain('"users": 2');
    expect(element.querySelectorAll('li')[1]?.textContent).toContain('base indisponible');
    expect(await axeViolations(element)).toEqual([]);
    buttons[0]!.click();
    await fixture.whenStable();
    expect(element.querySelector('pre')).toBeNull();
  });

  it('ne propose pas de détail quand il n’y en a pas', async () => {
    const { element } = await render([{ ...success, status: 'running', finishedAt: null, stats: null }]);
    expect(element.querySelector('li button')).toBeNull();
    expect(element.querySelector('li')?.textContent).toContain('En cours');
  });

  it('présente les exécutions par pages', async () => {
    const { fixture, element } = await render(Array.from({ length: 15 }, (_, index) => ({ ...success, id: 100 - index })));
    expect(element.querySelectorAll('li')).toHaveLength(10);
    expect(element.querySelector('p-paginator')?.textContent).toContain('1 à 10 sur 15');
    element.querySelector<HTMLButtonElement>('.p-paginator-next')!.click();
    await fixture.whenStable();
    expect(element.querySelectorAll('li')).toHaveLength(5);
    expect(fixture.componentInstance.first()).toBe(10);
  });

  it('annonce un journal vide, et le chargement', async () => {
    expect((await render([])).element.textContent).toContain('Aucune exécution enregistrée.');
    expect((await render([], true)).element.querySelector('[aria-busy="true"]')).not.toBeNull();
  });
});
