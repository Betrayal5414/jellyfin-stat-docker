import { TestBed } from '@angular/core/testing';
import type { TimeseriesResponse } from '@contracts';
import { axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { ThemeService } from '../../../core/theme/theme.service';
import { TrendChart, trendSeries } from './trend-chart';

const MINUTE = 60_000;
const period = { from: '2026-11-21', to: '2026-11-22', since: null, timezone: 'Europe/Paris' };
const value = (watchCount: number, minutes = watchCount * 60) => ({ watchCount, totalPlayMs: minutes * MINUTE });

/** Regroupement par utilisateur : `count` utilisateurs, le n-ième ayant n visionnages le 21/11. */
const byUser = (count: number): TimeseriesResponse => ({
  period, granularity: 'day', groupBy: 'user', periods: ['2026-11-21', '2026-11-22'],
  series: Array.from({ length: count }, (_, index) => ({ key: `u${index + 1}`, label: `Utilisateur ${index + 1}`, values: [value(index + 1), value(0)] })),
});

const firstRow = (element: HTMLElement) => [...(element.querySelector('tbody tr')?.querySelectorAll('th, td') ?? [])].map((cell) => cell.textContent?.trim());

describe('TrendChart', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [TrendChart], providers: provideTestOptimus() });
  });

  async function render(data: TimeseriesResponse, metric: 'time' | 'count' | 'mixed' = 'time') {
    const fixture = TestBed.createComponent(TrendChart);
    fixture.componentRef.setInput('data', data);
    fixture.componentRef.setInput('metric', metric);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('garde 6 groupes au plus, les 5 premiers et « Autres », sans perdre de valeur', () => {
    const series = trendSeries(byUser(11), 'count');
    expect(series.map((serie) => serie.label)).toEqual(['Utilisateur 11', 'Utilisateur 10', 'Utilisateur 9', 'Utilisateur 8', 'Utilisateur 7', 'Autres (6)']);
    expect(series.at(-1)?.values[0]).toEqual({ watchCount: 1 + 2 + 3 + 4 + 5 + 6, totalPlayMs: (1 + 2 + 3 + 4 + 5 + 6) * 60 * MINUTE });
    const sum = (list: ReturnType<typeof trendSeries>) => list.reduce((acc, serie) => acc + serie.values[0]!.watchCount, 0);
    expect(sum(series)).toBe(66);
    expect(trendSeries(byUser(6), 'count')).toHaveLength(6);
  });

  it('trie par la mesure choisie et retire les groupes vides', () => {
    const data: TimeseriesResponse = {
      period, granularity: 'day', groupBy: 'library', periods: ['2026-11-21'],
      series: [
        { key: 'a', label: 'Courts', values: [value(5, 10)] },
        { key: 'b', label: 'Longs', values: [value(1, 300)] },
        { key: 'c', label: 'Vide', values: [value(0)] },
      ],
    };
    expect(trendSeries(data, 'count').map((serie) => serie.label)).toEqual(['Courts', 'Longs']);
    expect(trendSeries(data, 'time').map((serie) => serie.label)).toEqual(['Longs', 'Courts']);
  });

  it('affiche le tableau des données sur demande, sans violation AXE', async () => {
    const { fixture, element } = await render(byUser(2), 'count');
    const table = element.querySelector('.table-wrap')!;
    expect(table.classList.contains('sr-only')).toBe(true);
    expect([...element.querySelectorAll('thead th')].map((cell) => cell.textContent)).toEqual(['Période', 'Utilisateur 2', 'Utilisateur 1', 'Total']);
    expect(firstRow(element)).toEqual(['21/11/2026', '2', '1', '3']);

    const button = element.querySelector<HTMLButtonElement>('button.toggle')!;
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(table.classList.contains('sr-only')).toBe(false);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('écrit le temps dans le tableau quand la mesure est le temps', async () => {
    const { element } = await render(byUser(1), 'time');
    expect(firstRow(element)).toEqual(['21/11/2026', '1 h 00']);
  });

  it('suit la forme choisie dans Apparence, sauf en « Mélangé » et pour moins de 5 points', async () => {
    const theme = TestBed.inject(ThemeService);
    theme.chartShape.set('stacked');
    const days = Array.from({ length: 6 }, (_, index) => `2026-11-${String(20 + index).padStart(2, '0')}`);
    const six: TimeseriesResponse = { ...byUser(2), periods: days, series: byUser(2).series.map((serie) => ({ ...serie, values: days.map(() => value(1)) })) };
    type Chart = { chartData: () => { datasets: { type: string; fill?: unknown }[] }; chartOptions: () => { scales: { y: { stacked: boolean } } } };
    const types = async (data: TimeseriesResponse, metric: 'time' | 'mixed') => {
      const { fixture } = await render(data, metric);
      const chart = fixture.componentInstance as unknown as Chart;
      return { types: chart.chartData().datasets.map((dataset) => dataset.type), stacked: chart.chartOptions().scales.y.stacked };
    };
    expect(await types(six, 'time')).toEqual({ types: ['line', 'line'], stacked: true });
    expect((await types(six, 'mixed')).types).toEqual(['bar', 'bar', 'line']);
    expect((await types(byUser(2), 'time')).types).toEqual(['bar', 'bar']);
  });

  it('en « Mélangé », empile les visionnages et ajoute la courbe et la colonne du temps total, sans violation AXE', async () => {
    const { fixture, element } = await render(byUser(2), 'mixed');
    expect([...element.querySelectorAll('thead th')].map((cell) => cell.textContent)).toEqual(['Période', 'Utilisateur 2', 'Utilisateur 1', 'Total', 'Temps total']);
    expect(firstRow(element)).toEqual(['21/11/2026', '2', '1', '3', '3 h 00']);
    const chart = fixture.componentInstance as unknown as { chartData: () => { datasets: { type: string; label: string; yAxisID: string; data: number[] }[] } };
    const datasets = chart.chartData().datasets;
    expect(datasets.map((dataset) => [dataset.type, dataset.label, dataset.yAxisID])).toEqual([
      ['bar', 'Utilisateur 2', 'y'],
      ['bar', 'Utilisateur 1', 'y'],
      ['line', 'Temps total', 'y2'],
    ]);
    expect(datasets[2]!.data).toEqual([3, 0]);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('sur téléphone, sépare les visionnages et le temps en deux graphiques', async () => {
    stubPhone(true);
    const { element } = await render(byUser(2), 'mixed');
    vi.unstubAllGlobals();
    expect(element.querySelectorAll('p-chart')).toHaveLength(2);
    expect([...element.querySelectorAll('.panel__title')].map((title) => title.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['Visionnages 3', 'Temps total 3 h 00']);
    expect(await axeViolations(element)).toEqual([]);
  });
});
