import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { LiveSessionDto } from '@contracts';
import { liveSession } from '../../../../testing/live-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { LiveSessionsTable } from './live-sessions-table';

const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim();

describe('LiveSessionsTable', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ imports: [LiveSessionsTable], providers: [provideRouter([]), ...provideTestOptimus()] }),
  );

  async function render(sessions: LiveSessionDto[]) {
    const fixture = TestBed.createComponent(LiveSessionsTable);
    fixture.componentRef.setInput('sessions', sessions);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('montre média, utilisateur, progression et méthode sur une ligne, sans violation AXE', async () => {
    const { element } = await render([liveSession()]);
    const cells = [...element.querySelectorAll('tbody tr td')];
    expect(text(cells[0]?.querySelector('a'))).toBe('Severance - Le froid');
    expect(cells[0]?.querySelector('a')?.getAttribute('href')).toBe(`/series/${'d1'.padEnd(32, '0')}/episodes/${'e1'.padEnd(32, '0')}`);
    expect(text(cells[0]?.querySelector('span'))).toBe('Saison 1 · Épisode 1');
    expect(text(cells[1]?.querySelector('a'))).toBe('Alice');
    expect(text(cells[1]?.querySelector('span.block'))).toBe('Salon · Jellyfin Android TV');
    expect(text(cells[2]?.querySelector('.sr-only'))).toBe('Lecture,');
    // Lecture en cours : l'égaliseur à la place de ▶.
    expect(cells[2]?.querySelector('app-playing-bars')).not.toBeNull();
    expect(cells[2]?.querySelector('.ti-player-pause')).toBeNull();
    expect(text(cells[2])).toContain('25 %');
    expect(text(cells[2]?.querySelector('span.block'))).toBe('15:00 / 1:00:00');
    expect(text(cells[3]?.querySelector('p-tag'))).toBe('Directe');
    expect(text(cells[3]?.querySelector('span.block'))).toBe('1080p H264 SDR');
    // Épisode : l'affiche de la série.
    expect(element.querySelector('img')?.getAttribute('src')).toContain(`images/items/${'d1'.padEnd(32, '0')}/Primary`);
    expect(element.querySelector('app-live-session-details')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('déplie le détail d’une lecture, et le garde déplié après une actualisation', async () => {
    const { fixture, element } = await render([liveSession({ state: 'paused' })]);
    // En pause : l'icône ⏸, sans égaliseur.
    expect(element.querySelector('app-playing-bars')).toBeNull();
    expect(element.querySelector('.ti-player-pause')).not.toBeNull();
    const toggle = element.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    expect(toggle.getAttribute('aria-label')).toBe('Afficher le détail de Severance - Le froid (Alice)');
    toggle.click();
    await fixture.whenStable();
    expect(element.querySelector('app-live-session-details')).not.toBeNull();
    expect(element.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded')).toBe('true');
    expect(text(element.querySelectorAll('tbody tr td')[2])).toContain('En pause');

    // Nouvelle réponse du serveur (objets neufs) : la ligne reste dépliée et n'est pas recréée (affiche gardée).
    const poster = element.querySelector('app-poster');
    fixture.componentRef.setInput('sessions', [liveSession({ positionTicks: 20 * 600_000_000 })]);
    await fixture.whenStable();
    expect(element.querySelector('app-live-session-details')).not.toBeNull();
    expect(element.querySelector('app-poster')).toBe(poster);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('signale le transcodage, et un film mène à sa fiche', async () => {
    const movie = { ...liveSession().item, id: 'f1'.padEnd(32, '0'), name: 'Dune', type: 'Movie', productionYear: 2024 };
    const { element } = await render([liveSession({ series: null, item: movie, playMethod: 'Transcode' })]);
    const cells = [...element.querySelectorAll('tbody tr td')];
    expect(text(cells[0]?.querySelector('a'))).toBe('Dune (2024)');
    expect(text(cells[0]?.querySelector('span'))).toBe('Film');
    expect(cells[0]?.querySelector('a')?.getAttribute('href')).toBe(`/films/${'f1'.padEnd(32, '0')}`);
    expect(text(cells[3]?.querySelector('p-tag'))).toBe('Transcodage');
  });
});
