import { registerLocaleData } from '@angular/common';
import localeEnGb from '@angular/common/locales/en-GB';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { historyWatch, playbackSession } from '../../../../testing/history-fixtures';
import { expectNoFrench, loadEnglish, restoreFrench } from '../../../../testing/i18n';
import type { HistoryWatchRow } from '../../../interfaces/history-watch-row';

/** Date locale (le test ne dépend pas du fuseau de la machine). */
const at = (year: number, month: number, day: number, hour: number) => new Date(year, month - 1, day, hour, 5).toISOString();
const year = new Date().getFullYear();
const EPISODE = { id: 'e1'.padEnd(32, '0'), name: 'The Cold', type: 'Episode', indexNumber: 2, parentIndexNumber: 1, deleted: false };
const FILM = { id: 'c1'.padEnd(32, '0'), name: 'Arrival', type: 'Movie', indexNumber: null, parentIndexNumber: null, deleted: true };
const SHOW = { id: 'd1'.padEnd(32, '0'), name: 'Winter' };

describe('historique sur téléphone en anglais', () => {
  beforeAll(() => {
    registerLocaleData(localeEnGb);
    loadEnglish();
  });
  afterAll(() => restoreFrench());

  it('affiche les jours, les lignes et les étiquettes en anglais, sans violation AXE', async () => {
    const { HistoryList } = await import('./history-list');
    const { watchRow } = await import('../history-page/history-page');
    const { axeViolations, provideTestOptimus } = await import('../../../../testing/test-helpers');
    const { OPTIMUS_EN } = await import('../../../core/i18n/optimus-en');
    const episode = (id: number) => playbackSession({ id, item: EPISODE, series: SHOW, device: { id: 'device-1', name: 'Lounge' } });
    const rows: HistoryWatchRow[] = [
      watchRow({ ...historyWatch([episode(1), episode(2)], 7), watchedAt: at(year, 3, 2, 21), completed: true, completion: 0.98 }),
      watchRow({ ...historyWatch([playbackSession({ id: 3, series: null, item: FILM, state: 'interrupted' })]), watchedAt: at(2020, 12, 31, 8) }),
    ];
    TestBed.configureTestingModule({ imports: [HistoryList], providers: [{ provide: LOCALE_ID, useValue: 'en-GB' }, ...provideTestOptimus(OPTIMUS_EN)] });
    const fixture = TestBed.createComponent(HistoryList);
    fixture.componentRef.setInput('rows', rows);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    const titles = [...element.querySelectorAll('h2')].map((title) => title.textContent?.trim());
    expect(titles[0]).toMatch(/^[A-Z][a-z]+day 2 March$/);
    expect(titles[1]).toBe('Thursday 31 December 2020');
    const text = element.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Season 1 · Episode 2 · 2 plays');
    expect(text).toContain('98%, finished');
    expect(text).toContain('Interrupted');
    expect(text).toContain('Deleted');
    expectNoFrench(element, ['Winter', 'The Cold', 'Arrival', 'Alice', 'Lounge', 'Jellyfin Web']);
    expect(await axeViolations(element)).toEqual([]);
  });
});
