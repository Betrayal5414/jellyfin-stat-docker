import { TestBed } from '@angular/core/testing';
import type { TimeseriesResponse } from '@contracts';
import { axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { ACTIVITY_MEASURE_KEY, ActivityChart, readStoredMeasure } from './activity-chart';

const MINUTE = 60_000;
const period = { from: '2026-11-21', to: '2026-11-22', since: null, timezone: 'Europe/Paris' };
const data = (movieMinutes: number): TimeseriesResponse => ({
  period, granularity: 'day', groupBy: 'mediaType', periods: ['2026-11-21', '2026-11-22'],
  series: [
    { key: 'Movie', label: 'Films', values: [{ watchCount: movieMinutes > 0 ? 2 : 0, totalPlayMs: movieMinutes * MINUTE }, { watchCount: 0, totalPlayMs: 0 }] },
    { key: 'Episode', label: 'Séries', values: [{ watchCount: movieMinutes > 0 ? 3 : 0, totalPlayMs: 90 * MINUTE }, { watchCount: 0, totalPlayMs: 0 }] },
  ],
});

type Internals = {
  chartData(): { datasets: { type: string; label: string; data: number[]; yAxisID: string }[] };
  chartOptions(): { scales: Record<string, unknown> };
};

describe('ActivityChart', () => {
  beforeEach(() => {
    localStorage.removeItem(ACTIVITY_MEASURE_KEY);
    TestBed.configureTestingModule({ imports: [ActivityChart], providers: provideTestOptimus() });
  });

  async function render(value: TimeseriesResponse | undefined, loading = false) {
    const fixture = TestBed.createComponent(ActivityChart);
    fixture.componentRef.setInput('data', value);
    fixture.componentRef.setInput('loading', loading);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement, chart: fixture.componentInstance as unknown as Internals };
  }

  const choose = async (element: HTMLElement, fixture: { whenStable(): Promise<unknown> }, label: string) => {
    [...element.querySelectorAll<HTMLElement>('p-selectbutton [role="radio"], p-selectbutton button, p-selectbutton .p-togglebutton')]
      .find((option) => option.textContent?.trim() === label)!
      .click();
    await fixture.whenStable();
  };

  it('double le graphique d’un tableau pour les lecteurs d’écran, sans violation AXE', async () => {
    const { element } = await render(data(201));
    expect([...element.querySelectorAll('thead th')].map((cell) => cell.textContent)).toEqual(['Période', 'Films', 'Séries']);
    expect(element.querySelector('tbody tr')?.textContent).toContain('2 visionnages, 3 h 21');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('propose Temps, Visionnages et Mélangé ; Temps par défaut', async () => {
    const { element, chart } = await render(data(201));
    expect(element.querySelector('p-selectbutton')?.textContent).toContain('Mélangé');
    expect(chart.chartData().datasets.map((d) => d.data[0])).toEqual([3.35, 1.5]);
  });

  it('montre le nombre de visionnages, et mémorise le choix', async () => {
    const { fixture, element, chart } = await render(data(201));
    await choose(element, fixture, 'Visionnages');
    expect(chart.chartData().datasets.map((d) => d.data[0])).toEqual([2, 3]);
    expect(localStorage.getItem(ACTIVITY_MEASURE_KEY)).toBe('plays');
    expect(readStoredMeasure()).toBe('plays');
  });

  it('en « Mélangé », superpose les visionnages en barres et le temps total en courbe sur un second axe', async () => {
    localStorage.setItem(ACTIVITY_MEASURE_KEY, 'mixed');
    const { element, chart } = await render(data(201));
    const datasets = chart.chartData().datasets;
    expect(datasets.map((d) => [d.type, d.label, d.yAxisID])).toEqual([['bar', 'Films', 'y'], ['bar', 'Séries', 'y'], ['line', 'Temps total', 'y2']]);
    expect(datasets[2]!.data).toEqual([4.85, 0]);
    expect(Object.keys(chart.chartOptions().scales)).toEqual(['x', 'y', 'y2']);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('range le tableau dans un bloc masqué : posé sur le tableau, « sr-only » élargissait la page sur téléphone', async () => {
    const { element } = await render(data(201));
    const table = element.querySelector('table')!;
    expect(table.classList.contains('sr-only')).toBe(false);
    expect(table.parentElement?.classList.contains('sr-only')).toBe(true);
  });

  describe('sur téléphone', () => {
    beforeEach(() => stubPhone(true));
    afterEach(() => vi.unstubAllGlobals());
    const titles = (element: HTMLElement) => [...element.querySelectorAll('.panel__title')].map((title) => title.textContent?.replace(/\s+/g, ' ').trim());

    it('en « Mélangé », sépare les visionnages et le temps en deux graphiques, sans violation AXE', async () => {
      localStorage.setItem(ACTIVITY_MEASURE_KEY, 'mixed');
      const { element } = await render(data(201));
      expect(element.querySelectorAll('p-chart')).toHaveLength(2);
      expect(titles(element)).toEqual(['Visionnages 5', 'Temps total 4 h 51']);
      expect(element.textContent).toContain('Du 21/11/2026 au 22/11/2026');
      expect(await axeViolations(element)).toEqual([]);
    });

    it('pour une seule mesure, garde un seul graphique', async () => {
      const { element } = await render(data(201));
      expect(element.querySelectorAll('p-chart')).toHaveLength(1);
      expect(titles(element)).toEqual(['Temps total 4 h 51']);
    });
  });

  it('ignore une valeur mémorisée inconnue', () => {
    localStorage.setItem(ACTIVITY_MEASURE_KEY, 'n’importe quoi');
    expect(readStoredMeasure()).toBe('time');
  });

  it('annonce l’absence de lecture plutôt qu’un graphique vide', async () => {
    const { element } = await render(data(0));
    expect(element.querySelector('p-chart')).toBeNull();
    expect(element.textContent).toContain('Aucune lecture sur cette période.');
  });
});
