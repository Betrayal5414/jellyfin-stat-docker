import { TestBed } from '@angular/core/testing';
import type { TimeseriesResponse } from '@contracts';
import { axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { ComparisonChart } from './comparison-chart';

const series = (periods: string[], counts: number[]): TimeseriesResponse => ({
  period: { from: periods[0]!, to: periods.at(-1)!, since: null, timezone: 'Europe/Paris' },
  granularity: 'day', groupBy: 'none', periods,
  series: [{ key: 'all', label: 'Total', values: counts.map((watchCount) => ({ watchCount, totalPlayMs: watchCount * 3_600_000 })) }],
});

describe('ComparisonChart', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [ComparisonChart], providers: provideTestOptimus() }));

  it('aligne les deux périodes point par point, la plus longue donnant la longueur, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(ComparisonChart);
    fixture.componentRef.setInput('current', series(['2026-11-01', '2026-11-02'], [2, 0]));
    fixture.componentRef.setInput('previous', series(['2026-10-01', '2026-10-02', '2026-10-03'], [1, 3, 1]));
    fixture.componentRef.setInput('metric', 'count');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const rows = [...element.querySelectorAll('tbody tr')].map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['1', '01/11/2026 : 2', '01/10/2026 : 1'],
      ['2', '02/11/2026 : 0', '02/10/2026 : 3'],
      ['3', '—', '03/10/2026 : 1'],
    ]);
    // Axe du bas : le jour du mois de la période choisie, rien au-delà de sa fin.
    const chart = fixture.componentInstance as unknown as { chartData: () => { labels: string[] } };
    expect(chart.chartData().labels).toEqual(['1', '2', '']);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('date l’axe du bas d’après la période choisie, pas d’après le rang', async () => {
    const fixture = TestBed.createComponent(ComparisonChart);
    fixture.componentRef.setInput('current', series(['2026-11-23', '2026-11-30', '2026-12-01'], [1, 2, 3]));
    fixture.componentRef.setInput('previous', series(['2026-10-24', '2026-10-31', '2026-11-01'], [1, 2, 3]));
    await fixture.whenStable();
    const chart = fixture.componentInstance as unknown as { chartData: () => { labels: string[] } };
    expect(chart.chartData().labels).toEqual(['23', '30', '1']);
  });

  it('en « Mélangé », montre les visionnages en barres et le temps en courbes, et les deux dans le tableau', async () => {
    const fixture = TestBed.createComponent(ComparisonChart);
    fixture.componentRef.setInput('current', series(['2026-11-01'], [2]));
    fixture.componentRef.setInput('previous', series(['2026-10-01'], [1]));
    fixture.componentRef.setInput('metric', 'mixed');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const cells = [...element.querySelectorAll('tbody td')].map((cell) => cell.textContent);
    expect(cells).toEqual(['01/11/2026 : 2 visionnages, 2 h 00', '01/10/2026 : 1 visionnage, 1 h 00']);
    const chart = fixture.componentInstance as unknown as { chartData: () => { datasets: { type: string; label: string; data: number[] }[] } };
    expect(chart.chartData().datasets.map((dataset) => [dataset.type, dataset.label, dataset.data])).toEqual([
      ['bar', 'Visionnages, période choisie', [2]],
      ['bar', 'Visionnages, période de référence', [1]],
      ['line', 'Temps, période choisie', [2]],
      ['line', 'Temps, période de référence', [1]],
    ]);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('ne garde la légende du graphique qu’en « Mélangé » (les périodes sont nommées dans le sous-titre de la carte)', async () => {
    const fixture = TestBed.createComponent(ComparisonChart);
    fixture.componentRef.setInput('current', series(['2026-11-01'], [2]));
    fixture.componentRef.setInput('previous', series(['2026-10-01'], [1]));
    const chart = fixture.componentInstance as unknown as { chartOptions: () => { plugins: { legend: { display: boolean } } } };
    fixture.componentRef.setInput('metric', 'time');
    await fixture.whenStable();
    expect(chart.chartOptions().plugins.legend.display).toBe(false);
    fixture.componentRef.setInput('metric', 'mixed');
    await fixture.whenStable();
    expect(chart.chartOptions().plugins.legend.display).toBe(true);
  });

  it('sur téléphone, donne un graphique par mesure, et range le tableau dans un bloc masqué', async () => {
    stubPhone(true);
    const fixture = TestBed.createComponent(ComparisonChart);
    fixture.componentRef.setInput('current', series(['2026-11-01'], [2]));
    fixture.componentRef.setInput('previous', series(['2026-10-01'], [1]));
    fixture.componentRef.setInput('metric', 'mixed');
    await fixture.whenStable();
    vi.unstubAllGlobals();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelectorAll('p-chart')).toHaveLength(2);
    expect([...element.querySelectorAll('.panel')].map((panel) => panel.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Visionnages Période choisie 2 Référence 1',
      'Temps Période choisie 2 h 00 Référence 1 h 00',
    ]);
    expect(element.querySelector('table')?.parentElement?.classList.contains('sr-only')).toBe(true);
    expect(await axeViolations(element)).toEqual([]);
  });
});
