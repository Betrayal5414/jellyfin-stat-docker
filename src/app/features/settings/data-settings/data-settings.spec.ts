import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { HistoryListResponse } from '@contracts';
import { playbackSession } from '../../../../testing/history-fixtures';
import { backupList, importList } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { DataSettings, HIDDEN_LIMIT } from './data-settings';

const ONE_HIDDEN: HistoryListResponse = { total: 1, items: [playbackSession({ hiddenAt: '2026-11-24T10:00:00.000Z', counted: null })] };

describe('onglet Données', () => {
  let http: HttpTestingController;
  let hidden: HistoryListResponse;

  beforeEach(() => {
    hidden = ONE_HIDDEN;
    TestBed.configureTestingModule({
      imports: [DataSettings],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(): Promise<{ fixture: ComponentFixture<DataSettings>; element: HTMLElement }> {
    const fixture = TestBed.createComponent(DataSettings);
    TestBed.tick();
    const list = http.expectOne((r) => r.url === 'api/v1/history');
    expect(list.request.params.get('hidden')).toBe('only');
    expect(list.request.params.get('includeShort')).toBe('true');
    expect(list.request.params.get('limit')).toBe(String(HIDDEN_LIMIT));
    list.flush(hidden);
    TestBed.tick();
    // Chaque carte lit sa propre liste.
    for (const request of http.match('api/v1/backups')) request.flush(backupList);
    for (const request of http.match('api/v1/imports')) request.flush(importList);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('liste les lectures masquées et les imports, sans violation AXE', async () => {
    const { fixture, element } = await render();
    expect(element.textContent).toContain('Sauvegardes');
    // La carte donne le nombre ; la liste s'ouvre dans une boîte de dialogue.
    const hiddenTitle = [...element.querySelectorAll('.p-card-title')].find((title) => title.textContent?.includes('Lectures masquées'));
    expect(hiddenTitle?.querySelector('p-tag')?.textContent?.trim()).toBe('1 lecture');
    expect(document.body.textContent).not.toContain('Série - Le froid');
    await openHidden(fixture, element);
    expect(document.body.textContent).toContain('Série - Le froid');
    expect(element.textContent).toContain('Imports');
    expect(element.textContent).toContain('jellystat.jsonl');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('rend une lecture visible', async () => {
    const { fixture, element } = await render();
    await openHidden(fixture, element);
    document.querySelector<HTMLButtonElement>('button[aria-label^="Rendre visible"]')!.click();
    TestBed.tick();
    const request = http.expectOne((r) => r.method === 'PATCH' && r.url === 'api/v1/history/9');
    expect(request.request.body).toEqual({ hidden: false });
    request.flush({ session: playbackSession() });
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
    http.expectOne((r) => r.url === 'api/v1/history').flush({ total: 0, items: [] });
    await fixture.whenStable();
    expect(element.textContent).toContain('Aucune lecture masquée.');
  });

  it('rend visibles toutes les lectures masquées en une fois, avec l’affiche de chaque média', async () => {
    const { fixture, element } = await render();
    await openHidden(fixture, element);
    expect(document.querySelector('p-dialog app-poster, .p-dialog app-poster')).not.toBeNull();
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Tout rendre visible'))!.click();
    TestBed.tick();
    const request = http.expectOne((r) => r.method === 'POST' && r.url === 'api/v1/history/hide');
    expect(request.request.body).toEqual({ ids: [9], hidden: false });
    request.flush({ updated: 1 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
    http.expectOne((r) => r.url === 'api/v1/history').flush({ total: 0, items: [] });
    await fixture.whenStable();
    expect(element.textContent).toContain('Aucune lecture masquée.');
  });

  async function openHidden(fixture: ComponentFixture<DataSettings>, element: HTMLElement): Promise<void> {
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Voir les lectures masquées'))!.click();
    await fixture.whenStable();
  }

  it('sur téléphone, les lectures masquées en liste, page par page', async () => {
    stubPhone(true);
    try {
      hidden = { total: 12, items: Array.from({ length: 12 }, (_, index) => playbackSession({ id: index + 1, hiddenAt: '2026-11-24T10:00:00.000Z', counted: null })) };
      const { fixture, element } = await render();
      await openHidden(fixture, element);
      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
      const eyes = () => dialog.querySelectorAll('button[aria-label^="Rendre visible"]').length;
      expect(dialog.querySelector('table')).toBeNull();
      expect(eyes()).toBe(10);
      expect(await axeViolations(dialog)).toEqual([]);
      dialog.querySelector<HTMLButtonElement>('.p-paginator-next')!.click();
      await fixture.whenStable();
      expect(eyes()).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
