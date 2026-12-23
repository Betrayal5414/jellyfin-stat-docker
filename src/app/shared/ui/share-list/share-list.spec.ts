import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { UNKNOWN_GREY } from '../../../core/theme/chart-palettes';
import { ThemeService } from '../../../core/theme/theme.service';
import type { ShareEntry } from '../../../interfaces/share-entry';
import { ShareList } from './share-list';

describe('ShareList', () => {
  beforeEach(() => {
    localStorage.removeItem('jfs-share-style');
    localStorage.removeItem('jfs-share-measure');
    TestBed.configureTestingModule({ imports: [ShareList], providers: provideTestOptimus() });
  });

  async function render(entries: ShareEntry[]) {
    const fixture = TestBed.createComponent(ShareList);
    fixture.componentRef.setInput('entries', entries);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('dessine une barre décorative et une légende (nom, détail, part arrondie), sans violation AXE', async () => {
    const element = await render([
      { label: 'Séries', value: 1_999, detail: '1 911 visionnages · 54 j 13 h' },
      { label: 'Documentaires', value: 1, detail: '1 visionnage · 1 h 27' },
    ]);
    const rows = [...element.querySelectorAll('.legend__row')].map((row) => [...row.querySelectorAll('span')].slice(1).map((part) => part.textContent?.trim()));
    // Arrondi classique : 0,05 % s'écrit 0 %.
    expect(rows).toEqual([
      ['Séries', '1 911 visionnages · 54 j 13 h', '100 %'],
      ['Documentaires', '1 visionnage · 1 h 27', '0 %'],
    ]);
    const meter = element.querySelector('p-metergroup')!;
    expect(meter.getAttribute('aria-hidden')).toBe('true');
    // La part invisible reste dans la légende mais pas dans la barre ; la légende d'Optimus n'est pas affichée.
    expect(meter.querySelectorAll('.p-metergroup-meter')).toHaveLength(1);
    expect(meter.querySelector('.p-metergroup-label-list')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('prend les couleurs de la palette dans l’ordre, la couleur imposée et le gris pour l’inconnu', async () => {
    const theme = TestBed.inject(ThemeService);
    // Deux entrées prennent une couleur de la palette (Séries, Animés) : la couleur imposée et l'inconnue n'en prennent pas.
    const groups = theme.chartColors().groups(2);
    const grey = UNKNOWN_GREY[theme.isDark() ? 'dark' : 'light'];
    const element = await render([
      { label: 'Films', value: 3, detail: '', color: 'rgb(1, 2, 3)' },
      { label: 'Séries', value: 3, detail: '' },
      { label: 'Inconnue', value: 1, detail: '', unknown: true },
      { label: 'Animés', value: 1, detail: '' },
    ]);
    const dots = [...element.querySelectorAll<HTMLElement>('.legend__dot')].map((dot) => dot.style.backgroundColor);
    const css = (hex: string) => {
      const probe = document.createElement('span');
      probe.style.backgroundColor = hex;
      return probe.style.backgroundColor;
    };
    expect(dots).toEqual(['rgb(1, 2, 3)', css(groups[0]!), css(grey), css(groups[1]!)]);
  });

  it('barres pleines : une barre teintée par entrée, nom, détail et part, sans violation AXE', async () => {
    TestBed.inject(ThemeService).shareStyle.set('filled');
    const element = await render([
      { label: 'Séries', value: 3, detail: '3 visionnages · 2 h 00' },
      { label: 'Inconnue', value: 1, detail: '1 visionnage · 40 min', unknown: true },
    ]);
    expect(element.querySelector('p-metergroup')).toBeNull();
    const rows = [...element.querySelectorAll('.filled__row')];
    expect(rows.map((row) => [...row.querySelectorAll('.filled__label, .filled__detail, .filled__percent')].map((part) => part.textContent?.trim()))).toEqual([
      ['Séries', '3 visionnages · 2 h 00', '75 %'],
      ['Inconnue', '1 visionnage · 40 min', '25 %'],
    ]);
    expect(rows.map((row) => row.querySelector<HTMLElement>('.filled__fill')!.style.width)).toEqual(['75%', '25%']);
    expect(rows[1]!.classList).toContain('filled__row--muted');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('affiche un message quand il n’y a rien à répartir (aucune entrée ou que des zéros)', async () => {
    expect((await render([])).textContent).toContain('Aucune donnée sur cette période.');
    expect((await render([{ label: 'Lundi', value: 0, detail: '0 visionnage · 0 s' }])).querySelector('p-metergroup')).toBeNull();
  });

  it('« Barres fines » : part et nom, détail, trait fin de la couleur de l’entrée, sans violation AXE', async () => {
    TestBed.inject(ThemeService).shareStyle.set('thin');
    const element = await render([
      { label: 'Films', value: 3, detail: '3 visionnages · 4 h' },
      { label: 'Séries', value: 1, detail: '1 visionnage · 1 h', color: '#123456' },
    ]);
    const text = (selector: string) => [...element.querySelectorAll(selector)].map((part) => part.textContent?.replace(/\s+/g, ' ').trim());
    expect(text('.thin__label')).toEqual(['75 % Films', '25 % Séries']);
    expect(text('.thin__detail')).toEqual(['3 visionnages · 4 h', '1 visionnage · 1 h']);
    const fills = [...element.querySelectorAll<HTMLElement>('.thin__fill')];
    expect(fills.map((fill) => fill.style.width)).toEqual(['75%', '25%']);
    expect(fills[1]!.style.backgroundColor).toBe('rgb(18, 52, 86)');
    expect(element.querySelector('.thin__track')!.getAttribute('aria-hidden')).toBe('true');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('« Anneau » : graphique décoratif, total au centre selon la mesure, puis la légende', async () => {
    const theme = TestBed.inject(ThemeService);
    theme.shareStyle.set('ring');
    const element = await render([
      { label: 'Films', value: 3 * 3_600_000, detail: '3 visionnages · 3 h' },
      { label: 'Séries', value: 3_600_000, detail: '1 visionnage · 1 h' },
    ]);
    expect(element.querySelector('.donut__chart')!.getAttribute('aria-hidden')).toBe('true');
    expect(element.querySelector('.donut__chart p-chart')).not.toBeNull();
    const total = (root: HTMLElement) => [...root.querySelectorAll('.donut__total > span')].map((part) => part.textContent?.trim());
    expect(total(element)).toEqual(['4 h 00', 'au total']);
    expect(element.querySelectorAll('.legend__row')).toHaveLength(2);
    expect(await axeViolations(element)).toEqual([]);

    theme.shareMeasure.set('count');
    const counted = await render([{ label: 'Films', value: 1200, detail: '' }, { label: 'Séries', value: 34, detail: '' }]);
    expect(total(counted)[0]?.replace(/\s/g, ' ')).toBe('1 234');
  });
});
