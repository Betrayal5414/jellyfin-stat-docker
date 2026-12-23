import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { PlaybackEventDto } from '@contracts';
import { playbackSession } from '../../../../testing/history-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { eventSessions } from '../history-detail-page/history-detail-page';
import { buildEventRows } from '../history-detail-page/playback-analysis';
import { EVENTS_PER_PAGE, EventTimeline } from './event-timeline';

const year = new Date().getFullYear();

/** Textes d'un élément séparés par une espace (à l'écran, la séparation vient de la mise en page). */
const text = (node: Element): string => {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  while (walker.nextNode()) parts.push(walker.currentNode.textContent!.replace(/\s+/g, ' ').trim());
  return parts.filter(Boolean).join(' ');
};

/** Événement à `seconds` secondes de 23 h 59 le 2 mars, heure locale (indépendant du fuseau de la machine). */
const event = (id: number, type: PlaybackEventDto['type'], seconds: number, position: number | null, changes: Partial<PlaybackEventDto> = {}): PlaybackEventDto => {
  const occurredAt = new Date(year, 2, 2, 23, 59, seconds).toISOString();
  return {
    id, type, source: 'websocket', occurredAt, receivedAt: occurredAt, sessionId: 9, jellyfinSessionId: 'jf-1', userId: null, itemId: null, deviceId: null,
    positionTicks: position === null ? null : position * 10_000_000, isPaused: type === 'pause', playMethod: 'DirectPlay',
    payload: type === 'progress' ? null : { PlayState: { IsPaused: type === 'pause' } }, ...changes,
  };
};

const EVENTS = [
  event(1, 'start', 0, 0),
  event(2, 'progress', 10, 10),
  event(3, 'progress', 20, 20),
  event(4, 'pause', 30, 30),
  event(5, 'resume', 90, 30),
  event(6, 'progress', 100, 40),
  event(7, 'stop', 110, 50),
];

describe('événements bruts sur téléphone : frise', () => {
  beforeAll(() => registerLocaleData(localeFr));

  async function render(events: PlaybackEventDto[], pauses = new Map<number, number | null>()) {
    TestBed.configureTestingModule({ imports: [EventTimeline], providers: [{ provide: LOCALE_ID, useValue: 'fr-FR' }, ...provideTestOptimus()] });
    const fixture = TestBed.createComponent(EventTimeline);
    fixture.componentRef.setInput('rows', buildEventRows(events));
    fixture.componentRef.setInput('sessions', eventSessions(playbackSession(), events));
    fixture.componentRef.setInput('pauses', pauses);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const lines = () => [...element.querySelectorAll<HTMLElement>('[role="listitem"]')];
    const open = async (index: number) => {
      lines()[index]!.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click();
      await fixture.whenStable();
    };
    return { fixture, element, lines, open };
  }

  it('range les étapes par jour, avec leur durée et leur position, sans violation AXE', async () => {
    const { element, lines } = await render(EVENTS, new Map([[4, 60_000]]));
    const days = [...element.querySelectorAll('h3')].map((title) => title.textContent?.trim());
    expect(days).toHaveLength(2);
    expect(days[0]).toMatch(/^[A-Z][a-z]+ 2 mars$/);
    expect(days[1]).toMatch(/^[A-Z][a-z]+ 3 mars$/);
    expect(lines().map(text)).toEqual([
      '23:59:00 Démarrage 0:00',
      '23:59:10 2 progressions 0:10 à 0:20',
      '23:59:30 Pause 1 min 0:30',
      '00:00:30 Reprise 0:30',
      '00:00:40 Progression 0:40',
      '00:00:50 Arrêt 0:50',
    ]);
    // Méthode et provenance identiques partout : une seule fois, en tête.
    expect(text(element)).toContain('Méthode : Directe · Suivi en direct');
    expect(element.querySelector('app-method-tag')).toBeNull();
    // Une progression seule n'a rien à déplier (pas de données d'origine).
    expect(lines()[4]!.querySelector('button')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('déplie les progressions réunies et les données d’origine d’un événement', async () => {
    const { element, lines, open } = await render(EVENTS);
    await open(1);
    expect([...lines()[1]!.querySelectorAll('li')].map(text)).toEqual(['23:59:10 Progression 0:10', '23:59:20 Progression 0:20']);
    await open(2);
    const pause = lines()[2]!;
    expect(pause.querySelector('button[aria-expanded="true"]')).not.toBeNull();
    expect(pause.querySelector('pre')?.textContent).toContain('"IsPaused": true');
    expect(pause.querySelector('app-method-tag')).not.toBeNull();
    expect(text(pause)).toContain('Suivi en direct');
    expect(await axeViolations(element)).toEqual([]);
    await open(2);
    expect(lines()[2]!.querySelector('pre')).toBeNull();
    expect(lines()[1]!.querySelectorAll('li')).toHaveLength(2);
  });

  it('méthode ou provenance qui change : sur chaque étape, et sur l’événement réuni qui diffère', async () => {
    const events = [
      event(1, 'start', 0, 0, { playMethod: 'Transcode' }),
      event(2, 'progress', 10, 10),
      event(3, 'progress', 20, 20, { source: 'polling' }),
      event(4, 'stop', 30, 30, { playMethod: null }),
    ];
    const { element, lines, open } = await render(events);
    expect(text(element)).not.toContain('Méthode :');
    expect(text(lines()[0]!)).toContain('Transcodage');
    expect(text(lines()[0]!)).toContain('Suivi en direct');
    // Méthode inconnue : pas d'étiquette vide.
    expect(lines()[2]!.querySelector('app-method-tag')).toBeNull();
    await open(1);
    const children = [...lines()[1]!.querySelectorAll('li')];
    expect(text(children[0]!)).not.toContain('Suivi');
    expect(text(children[1]!)).toContain('Suivi en direct (secours)');
  });

  it('avance rapide et retour en arrière : partie sautée ou revue', async () => {
    const { lines } = await render([
      event(1, 'start', 0, 0),
      event(2, 'progress', 10, 10),
      event(3, 'progress', 20, 140),
      event(4, 'progress', 30, 150),
      event(5, 'progress', 40, 40),
      event(6, 'stop', 50, 50),
    ]);
    expect(lines().map(text)).toEqual([
      '23:59:00 Démarrage 0:00',
      '23:59:10 Progression 0:10',
      '23:59:20 Avance rapide 2 min sautées 0:10 à 2:20',
      '23:59:30 Progression 2:30',
      '23:59:40 Retour en arrière 2 min revues 2:30 à 0:40',
      '23:59:50 Arrêt 0:50',
    ]);
  });

  it('au-delà d’une page, une pagination ; sans événement, un message', async () => {
    const many = Array.from({ length: EVENTS_PER_PAGE + 2 }, (_, index) => event(index + 1, index % 2 ? 'resume' : 'pause', index, 5));
    const { element, fixture, lines } = await render(many);
    expect(lines()).toHaveLength(EVENTS_PER_PAGE);
    element.querySelector<HTMLButtonElement>('.p-paginator-next')!.click();
    await fixture.whenStable();
    expect(lines()).toHaveLength(2);
    fixture.componentRef.setInput('rows', []);
    await fixture.whenStable();
    expect(element.textContent).toContain('Aucun événement enregistré pour cette lecture.');
    expect(element.querySelector('p-paginator')).toBeNull();
  });
});
