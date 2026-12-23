import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import type { ChartPanel } from '../../../interfaces/chart-panel';
import { PhoneChart } from './phone-chart';

const HOUR = 3_600_000;
const bar = { type: 'bar' };
const panels: ChartPanel[] = [
  {
    title: 'Visionnages', time: false, stacked: true, bars: true, showTotal: true,
    series: [
      { label: 'Séries', color: '#c026d3', values: [5, 2], dataset: bar },
      { label: 'Films', color: '#2dd4bf', values: [3, 0], dataset: bar },
    ],
  },
  { title: 'Temps total', time: true, stacked: false, bars: false, showTotal: true, series: [{ label: 'Temps total', color: '#93c5fd', values: [9.4 * HOUR, HOUR], dataset: { type: 'line' } }] },
];

type Options = { onClick(event: unknown, elements: { index: number }[]): void; scales: { x: { offset: boolean; stacked: boolean }; y: { stacked: boolean } } };
type Internals = { charts(): { data: { datasets: { label: string; data: (number | null)[] }[] }; options: Options }[] };

describe('PhoneChart', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [PhoneChart], providers: provideTestOptimus() }));

  async function render(value = panels) {
    const fixture = TestBed.createComponent(PhoneChart);
    fixture.componentRef.setInput('panels', value);
    fixture.componentRef.setInput('labels', ['24/11', '25/11']);
    fixture.componentRef.setInput('longLabels', ['mar. 24 nov.', 'mer. 25 nov.']);
    fixture.componentRef.setInput('rangeLabel', 'Du 24/11/2026 au 25/11/2026');
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement, chart: fixture.componentInstance as unknown as Internals };
  }
  const text = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ').trim();

  it('dessine un graphique par panneau et écrit les totaux de la période, sans violation AXE', async () => {
    const { element, chart } = await render();
    expect(element.querySelectorAll('p-chart')).toHaveLength(2);
    expect(text(element)).toBe('Du 24/11/2026 au 25/11/2026 Visionnages 10 Séries 7 Films 3 Temps total 10 h 24');
    // Le temps est dessiné en heures.
    expect(chart.charts()[1]!.data.datasets[0]!.data).toEqual([9.4, 1]);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('montre les valeurs de la barre touchée, puis revient aux totaux si on la touche à nouveau', async () => {
    const { fixture, element, chart } = await render();
    const touch = async (index: number) => {
      chart.charts()[1]!.options.onClick({}, [{ index }]);
      await fixture.whenStable();
    };
    await touch(0);
    expect(text(element)).toBe('mar. 24 nov. Visionnages 8 Séries 5 Films 3 Temps total 9 h 24');
    await touch(0);
    expect(text(element)).toContain('Du 24/11/2026 au 25/11/2026');
  });

  it('oublie la barre touchée quand les données changent', async () => {
    const { fixture, element, chart } = await render();
    chart.charts()[0]!.options.onClick({}, [{ index: 1 }]);
    await fixture.whenStable();
    expect(text(element)).toContain('mer. 25 nov.');
    fixture.componentRef.setInput('panels', [panels[0]]);
    await fixture.whenStable();
    expect(text(element)).toContain('Du 24/11/2026 au 25/11/2026');
  });

  it('aligne les deux graphiques : la courbe réserve la même place que les barres', async () => {
    const { chart } = await render();
    expect(chart.charts().map(({ options }) => options.scales.x.offset)).toEqual([true, true]);
  });

  it('sans total (comparaison), écrit « — » pour une période plus courte', async () => {
    const { fixture, element, chart } = await render([
      { title: 'Visionnages', time: false, stacked: false, bars: true, showTotal: false, series: [{ label: 'Période de référence', color: '#a1a1aa', values: [4, null], dataset: bar }] },
    ]);
    expect(text(element)).toBe('Du 24/11/2026 au 25/11/2026 Visionnages Période de référence 4');
    chart.charts()[0]!.options.onClick({}, [{ index: 1 }]);
    await fixture.whenStable();
    expect(text(element)).toBe('mer. 25 nov. Visionnages Période de référence —');
  });
});
