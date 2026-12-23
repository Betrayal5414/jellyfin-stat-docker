import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import type { HeatmapResponse } from '@contracts';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { Heatmap, heatmapCellText, heatmapLevel } from './heatmap';

const HOUR = 3_600_000;

function heatmap(values: Record<string, number> = {}): HeatmapResponse {
  const cells: HeatmapResponse['cells'] = [];
  for (let dow = 1; dow <= 7; dow += 1) {
    for (let hour = 0; hour < 24; hour += 1) {
      const hours = values[`${dow}-${hour}`] ?? 0;
      cells.push({ dow, hour, watchCount: Math.ceil(hours), totalPlayMs: hours * HOUR });
    }
  }
  return { period: { from: null, to: null, since: null, timezone: 'Europe/Paris' }, cells };
}

describe('Heatmap', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [Heatmap], providers: provideTestOptimus() }));

  async function createFixture(data: HeatmapResponse | undefined, loading = false) {
    const fixture = TestBed.createComponent(Heatmap);
    fixture.componentRef.setInput('data', data);
    fixture.componentRef.setInput('loading', loading);
    await fixture.whenStable();
    return fixture;
  }

  async function render(data: HeatmapResponse | undefined, loading = false) {
    return (await createFixture(data, loading)).nativeElement as HTMLElement;
  }

  it('gradue les teintes par rapport au créneau le plus chargé', () => {
    expect([0, 1, 25, 26, 50, 99, 100].map((value) => heatmapLevel(value, 100))).toEqual([0, 1, 1, 2, 2, 4, 4]);
    expect(heatmapLevel(5, 0)).toBe(0);
    expect(heatmapCellText({ watchCount: 0, totalPlayMs: 0 })).toBe('aucun visionnage');
    expect(heatmapCellText({ watchCount: 2, totalPlayMs: 2 * HOUR })).toBe('2 visionnages, 2 h 00 au total');
  });

  it('dessine 7 jours × 24 heures avec la valeur de chaque case en texte, sans violation AXE', async () => {
    // Samedi 20 h : 2 h ; mardi 9 h : 30 min.
    const fixture = await createFixture(heatmap({ '6-20': 2, '2-9': 0.5 }));
    const element = fixture.nativeElement as HTMLElement;
    const rows = [...element.querySelectorAll('table.heatmap tbody tr')];
    expect(rows).toHaveLength(7);
    expect(rows.every((row) => row.querySelectorAll('td').length === 24)).toBe(true);
    expect(rows[5]?.querySelector('th')?.textContent).toContain('Samedi');

    const saturday = rows[5]?.querySelectorAll('td')[20];
    expect(saturday?.className).toContain('level-4');
    expect(saturday?.querySelector('.sr-only')?.textContent?.trim()).toBe('2 visionnages, 2 h 00 au total');
    // Info-bulle Optimus : en haut, sauf sur les dernières heures (à gauche, pour rester dans l'écran).
    const tooltips = fixture.debugElement.queryAll(By.directive(Tooltip)).map((cell) => cell.injector.get(Tooltip));
    expect(tooltips).toHaveLength(7 * 24);
    expect(tooltips[5 * 24 + 20]?.tooltipPosition).toBe('top');
    expect(tooltips[23]?.tooltipPosition).toBe('left');
    expect(rows[1]?.querySelectorAll('td')[9]?.className).toContain('level-1');
    expect(rows[0]?.querySelectorAll('td')[0]?.className).toContain('level-0');

    expect(element.querySelector('.peak')?.textContent).toContain('samedi, de 20 h à 21 h');
    expect(element.querySelector('.scroll')?.getAttribute('aria-label')).toBe('Visionnages par jour et par heure');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('dit dans l’info-bulle le créneau d’une heure, cumulé sur tous les mêmes jours', async () => {
    const fixture = await createFixture(heatmap({ '6-20': 2 }));
    const saturday = (fixture.nativeElement as HTMLElement).querySelectorAll('table.heatmap tbody tr')[5]?.querySelectorAll('td')[20];
    saturday!.dispatchEvent(new MouseEvent('mouseenter'));
    const tooltip = await vi.waitFor(() => {
      const node = document.body.querySelector<HTMLElement>('.p-tooltip');
      expect(node).not.toBeNull();
      return node!;
    });
    expect([...tooltip.querySelectorAll('.p-tooltip-text > span')].map((line) => line.textContent?.trim())).toEqual([
      'Les samedis, 20 h – 21 h',
      '2 visionnages, 2 h 00 au total',
    ]);
    saturday!.dispatchEvent(new MouseEvent('mouseleave'));
    document.body.querySelectorAll('.p-tooltip').forEach((node) => node.remove());
  });

  describe('sur téléphone', () => {
    // Le détail est attaché au <body>.
    afterEach(() => document.body.querySelectorAll('.p-popover').forEach((node) => node.remove()));

    // Dimanche 19 h : 1 h ; dimanche 21 h : 2 h ; lundi 3 h : 30 min.
    async function renderSlots() {
      const fixture = await createFixture(heatmap({ '7-19': 1, '7-21': 2, '1-3': 0.5 }));
      const element = fixture.nativeElement as HTMLElement;
      const slots = [...element.querySelectorAll<HTMLButtonElement>('table.slots tbody button')];
      return { fixture, element, slots, sundayEvening: slots[6 * 4 + 3]! };
    }

    const detailPanel = (title: string) => document.body.querySelector<HTMLElement>(`[role="dialog"][aria-label="${title}"]`);

    it('regroupe les heures en quatre moments de la journée', async () => {
      const { element, slots, sundayEvening } = await renderSlots();
      const heads = [...element.querySelectorAll('table.slots th.part')].map((th) => th.textContent?.replace(/\s+/g, ' ').trim());
      expect(heads).toEqual(['Nuit 0–6 h', 'Matin 6–12 h', 'Après-midi 12–18 h', 'Soirée 18–24 h']);
      expect(slots).toHaveLength(7 * 4);
      expect(sundayEvening.getAttribute('aria-label')).toBe('Les dimanches, soirée (18 h – 24 h) : 3 visionnages, 3 h 00 au total');
      expect(sundayEvening.className).toContain('level-4');
      expect(slots[0]?.className).toContain('level-1');
      expect(slots[1]?.className).toContain('level-0');
    });

    it('ouvre le détail heure par heure d’un créneau, puis le referme, sans violation AXE', async () => {
      const { fixture, sundayEvening } = await renderSlots();
      sundayEvening.click();
      await fixture.whenStable();

      const panel = detailPanel('Les dimanches, soirée (18 h – 24 h)');
      expect(panel).not.toBeNull();
      expect(sundayEvening.getAttribute('aria-expanded')).toBe('true');
      expect([...panel!.querySelectorAll('li .sr-only')].map((node) => node.textContent?.trim())).toEqual([
        'De 18 h à 19 h : aucun visionnage',
        'De 19 h à 20 h : 1 visionnage, 1 h 00 au total',
        'De 20 h à 21 h : aucun visionnage',
        'De 21 h à 22 h : 2 visionnages, 2 h 00 au total',
        'De 22 h à 23 h : aucun visionnage',
        'De 23 h à 24 h : aucun visionnage',
      ]);
      expect(await axeViolations(panel!)).toEqual([]);

      panel!.querySelector<HTMLButtonElement>('button[aria-label="Fermer le détail"]')!.click();
      await fixture.whenStable();
      await vi.waitFor(() => expect(sundayEvening.getAttribute('aria-expanded')).toBe('false'));
    });
  });

  it('affiche un message sans visionnage, et un squelette pendant le chargement', async () => {
    expect((await render(heatmap())).textContent).toContain('Aucun visionnage sur cette période.');
    const loading = await render(undefined, true);
    expect(loading.querySelector('p-skeleton')).not.toBeNull();
    expect(loading.querySelector('table')).toBeNull();
  });
});
