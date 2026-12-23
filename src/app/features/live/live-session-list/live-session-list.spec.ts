import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { LiveSessionDto } from '@contracts';
import { liveSession } from '../../../../testing/live-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { LiveSessionList } from './live-session-list';

const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim();

describe('LiveSessionList', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [LiveSessionList], providers: [provideRouter([]), ...provideTestOptimus()] }));

  async function render(sessions: LiveSessionDto[]) {
    const fixture = TestBed.createComponent(LiveSessionList);
    fixture.componentRef.setInput('sessions', sessions);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('résume chaque lecture sur une ligne, sans violation AXE', async () => {
    const { element } = await render([liveSession(), liveSession({ jellyfinSessionId: 'jf-2', state: 'paused', playMethod: 'Transcode' })]);
    const rows = [...element.querySelectorAll('li > button')];
    expect(rows).toHaveLength(2);
    for (const part of ['Severance - Le froid', 'Saison 1 · Épisode 1', 'Alice · Salon', 'Lecture,', '25 %', '15:00 / 1:00:00', 'Directe']) expect(text(rows[0])).toContain(part);
    expect(text(rows[1])).toContain('En pause,');
    expect(text(rows[1]?.querySelector('p-tag'))).toBe('Transcodage');
    expect(element.querySelector('app-live-session-details')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('déplie le détail et les liens, et les garde après une actualisation', async () => {
    const { fixture, element } = await render([liveSession()]);
    const button = element.querySelector<HTMLButtonElement>('li > button')!;
    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect([...element.querySelectorAll('a')].map((link) => [text(link), link.getAttribute('href')])).toEqual([
      ['Le froid', `/series/${'d1'.padEnd(32, '0')}/episodes/${'e1'.padEnd(32, '0')}`],
      ['Alice', `/utilisateurs/${'b1'.padEnd(32, '0')}`],
    ]);
    expect(await axeViolations(element)).toEqual([]);

    const poster = element.querySelector('app-poster');
    fixture.componentRef.setInput('sessions', [liveSession({ positionTicks: 20 * 600_000_000 })]);
    await fixture.whenStable();
    expect(element.querySelector('app-live-session-details')).not.toBeNull();
    expect(element.querySelector('app-poster')).toBe(poster);
    button.click();
    await fixture.whenStable();
    expect(element.querySelector('app-live-session-details')).toBeNull();
  });
});
