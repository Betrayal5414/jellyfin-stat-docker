import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { historyWatch, playbackSession } from '../../../../testing/history-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import type { HistoryWatchRow } from '../../../interfaces/history-watch-row';
import { watchRow } from '../history-page/history-page';
import { HistoryList } from './history-list';

/** Date locale (le test ne dépend pas du fuseau de la machine). */
const at = (year: number, month: number, day: number, hour: number) => new Date(year, month - 1, day, hour, 5).toISOString();
const FILM = { id: 'c1'.padEnd(32, '0'), name: 'Film un', type: 'Movie', indexNumber: null, parentIndexNumber: null, deleted: true };
const year = new Date().getFullYear();
const rows: HistoryWatchRow[] = [
  watchRow({ ...historyWatch([playbackSession({ id: 1 }), playbackSession({ id: 2 })], 7), watchedAt: at(year, 3, 2, 21), completed: true, completion: 0.98 }),
  watchRow({ ...historyWatch([playbackSession({ id: 3, series: null, item: FILM })]), watchedAt: at(year, 3, 2, 13) }),
  watchRow({ ...historyWatch([playbackSession({ id: 4 })]), watchedAt: at(2020, 12, 31, 8) }),
];

describe('historique sur téléphone : liste par jour', () => {
  beforeAll(() => registerLocaleData(localeFr));

  async function render(inputs: Record<string, unknown> = {}) {
    TestBed.configureTestingModule({ imports: [HistoryList], providers: [{ provide: LOCALE_ID, useValue: 'fr-FR' }, ...provideTestOptimus()] });
    const fixture = TestBed.createComponent(HistoryList);
    for (const [name, value] of Object.entries({ rows, ...inputs })) fixture.componentRef.setInput(name, value);
    const opened: string[] = [];
    const toggled: string[] = [];
    fixture.componentInstance.opened.subscribe((row) => opened.push(row.key));
    fixture.componentInstance.toggled.subscribe((row) => toggled.push(row.key));
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    return { element, opened, toggled, buttons: [...element.querySelectorAll<HTMLButtonElement>('li button')] };
  }

  it('regroupe par jour, avec l’année seulement si ce n’est pas celle en cours, sans violation AXE', async () => {
    const { element, buttons, opened } = await render();
    const titles = [...element.querySelectorAll('h2')].map((title) => title.textContent?.trim());
    expect(titles).toHaveLength(2);
    expect(titles[0]).toMatch(/^[A-Z][a-z]+ 2 mars$/);
    expect(titles[1]).toBe('Jeudi 31 décembre 2020');
    expect(buttons.map((button) => button.closest('ul')!.querySelectorAll('li').length)).toEqual([2, 2, 1]);

    const text = buttons[0]!.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Série - Le froid');
    expect(text).toContain('Saison 1 · Épisode 2 · 2 lectures');
    // L'espace après le nom vient de la mise en page, pas du texte.
    expect(text).toMatch(/Alice ?· 21:05 · 1 h 24/);
    expect(text).toContain('98 %, terminé');
    // Étiquettes seulement quand il y a quelque chose à signaler.
    expect(buttons[0]!.querySelector('p-tag')).toBeNull();
    expect(buttons[1]!.querySelector('p-tag')?.textContent).toContain('Supprimé');

    buttons[1]!.click();
    expect(opened).toEqual([rows[1]!.key]);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('triée autrement que par date : pas de titre de jour, la date dans chaque ligne', async () => {
    const { element, buttons } = await render({ byDate: false });
    expect(element.querySelector('h2')).toBeNull();
    expect(buttons[2]!.textContent).toContain('31/12/2020');
  });

  it('pendant une sélection, chaque ligne est une case à cocher, sans violation AXE', async () => {
    const { element, buttons, opened, toggled } = await render({ selecting: true, selection: [rows[1]] });
    expect(buttons.map((button) => [button.getAttribute('role'), button.getAttribute('aria-checked')])).toEqual([
      ['checkbox', 'false'],
      ['checkbox', 'true'],
      ['checkbox', 'false'],
    ]);
    buttons[0]!.click();
    expect(toggled).toEqual([rows[0]!.key]);
    expect(opened).toEqual([]);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('annonce une liste vide', async () => {
    const { element } = await render({ rows: [] });
    expect(element.textContent).toContain('Aucun visionnage ne correspond à ces filtres.');
  });
});
