import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PlaybackSessionDto } from '@contracts';
import { historyWatch } from '../../../../testing/history-fixtures';
import { SessionActions } from '../../../core/history/session-actions';
import { answerConfirmations, axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { sessionTitle } from '../../pipes/format';
import { RecentActivity } from './recent-activity';

const MINUTE = 60_000;
const session = (id: number, state: PlaybackSessionDto['state'], episode: boolean): PlaybackSessionDto => ({
  id, source: 'websocket', state, endReason: null,
  user: { id: 'b2'.padEnd(32, '0'), name: 'Bruno', primaryImageTag: null },
  item: { id: `e${id}`.padEnd(32, '0'), name: episode ? 'Épisode 2' : 'Film', type: episode ? 'Episode' : 'Movie', indexNumber: episode ? 2 : null, parentIndexNumber: episode ? 1 : null, deleted: false },
  series: episode ? { id: 'd1'.padEnd(32, '0'), name: 'Série' } : null,
  seasonId: null, libraryId: null, device: null, client: episode ? 'Android TV' : null, playMethod: 'Transcode',
  startedAt: '2026-11-23T11:30:00.000Z', endedAt: null, lastEventAt: '2026-11-23T11:50:00.000Z',
  playDurationMs: 20 * MINUTE, pauseDurationMs: 0, startPositionTicks: 0, endPositionTicks: 0, maxPositionTicks: 0, runtimeTicks: null, isEstimated: false, hasGap: false, counted: null, hiddenAt: null, transcoding: null,
});

describe('RecentActivity', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [RecentActivity], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()] }));

  async function render(sessions: PlaybackSessionDto[]) {
    const fixture = TestBed.createComponent(RecentActivity);
    fixture.componentRef.setInput('watches', sessions.map((one) => historyWatch([one])));
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('compose le titre d’un épisode avec sa série, sa saison et son numéro', () => {
    expect(sessionTitle(session(1, 'ended', true))).toBe('Série - Épisode 2');
    expect(sessionTitle(session(2, 'ended', false))).toBe('Film');
  });

  it('liste les lectures et signale celles en cours ou en pause, sans violation AXE', async () => {
    const element = await render([session(1, 'active', true), session(2, 'paused', false), session(3, 'ended', false)]);
    const items = [...element.querySelectorAll('li')];
    expect(items).toHaveLength(3);
    expect(items[0]?.textContent).toContain('Bruno');
    expect(items[0]?.textContent).toContain('Android TV');
    expect(items.map((item) => item.querySelector('p-tag')?.textContent?.trim() ?? null)).toEqual(['En cours', 'En pause', null]);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('peut masquer le nom de l’utilisateur (fiche d’un utilisateur)', async () => {
    const fixture = TestBed.createComponent(RecentActivity);
    fixture.componentRef.setInput('watches', [historyWatch([session(1, 'ended', true)])]);
    fixture.componentRef.setInput('showUser', false);
    await fixture.whenStable();
    const meta = (fixture.nativeElement as HTMLElement).querySelector('.session__meta')?.textContent?.replace(/\s+/g, ' ').trim();
    expect(meta).not.toContain('Bruno');
    expect(meta).toMatch(/^Saison 1 · Épisode 2 · [^·]+ · 20 min · Android TV$/);
  });

  it('regroupe les reprises : durée cumulée, nombre de lectures et état de la dernière', async () => {
    const fixture = TestBed.createComponent(RecentActivity);
    fixture.componentRef.setInput('watches', [historyWatch([session(1, 'ended', false), { ...session(2, 'active', false), playDurationMs: 25 * MINUTE }])]);
    await fixture.whenStable();
    const items = [...(fixture.nativeElement as HTMLElement).querySelectorAll('li')];
    expect(items).toHaveLength(1);
    const meta = items[0]?.querySelector('.session__meta')?.textContent?.replace(/\s+/g, ' ').trim();
    expect(meta).toMatch(/^Bruno · [^·]+ · 45 min · 2 lectures$/);
    expect(items[0]?.querySelector('p-tag')?.textContent?.trim()).toBe('En cours');
  });

  it('ouvre le détail du visionnage dans une boîte au clic sur la ligne', async () => {
    const element = await render([session(3, 'ended', false)]);
    const row = element.querySelector<HTMLButtonElement>('li button[aria-haspopup="dialog"]')!;
    expect(row.textContent).toContain('Film');
    row.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.inject(HttpTestingController).expectOne('api/v1/settings/stats').flush({ settings: { completionRemainingMinutes: 10 }, state: {} });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Bruno');
    document.querySelectorAll('.p-dialog-mask').forEach((mask) => mask.remove());
  });

  it('affiche un message quand aucune lecture n’est enregistrée', async () => {
    const element = await render([]);
    expect(element.textContent).toContain('Aucune lecture enregistrée pour l');
  });

  it('propose de masquer ou de supprimer un visionnage depuis son menu', async () => {
    answerConfirmations(true);
    const http = TestBed.inject(HttpTestingController);
    const element = await render([session(3, 'ended', false)]);
    const button = element.querySelector<HTMLButtonElement>('li button[aria-haspopup="menu"]')!;
    expect(button.getAttribute('aria-label')).toBe('Actions sur la lecture de Film par Bruno');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((item) => item.textContent?.trim())).toEqual(['Masquer', 'Supprimer définitivement']);
    items[1]!.querySelector<HTMLElement>('a')!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const request = http.expectOne('api/v1/history/delete');
    expect(request.request.body).toEqual({ ids: [3] });
    const before = TestBed.inject(SessionActions).changes();
    request.flush({ deleted: 1, skipped: 0 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Les pages abonnées rechargent leurs chiffres.
    expect(TestBed.inject(SessionActions).changes()).toBe(before + 1);
    http.verify();
  });
});
