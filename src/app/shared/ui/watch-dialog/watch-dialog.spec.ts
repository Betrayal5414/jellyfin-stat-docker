import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { HistoryWatchDto } from '@contracts';
import { historyWatch, playbackSession } from '../../../../testing/history-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { WatchDialog, mergeSpans, placeSessions, type WatchSpan } from './watch-dialog';

const MINUTE = 60_000;
const MINUTE_TICKS = 600_000_000;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Visionnage repris : 0 → 21 min, puis 20 → 49 min d'un épisode de 50 min, terminé. */
function resumedWatch(): HistoryWatchDto {
  return {
    ...historyWatch([
      playbackSession({ id: 1, startedAt: '2026-12-01T19:41:00.000Z', endedAt: '2026-12-01T20:03:00.000Z', endPositionTicks: 21 * MINUTE_TICKS, maxPositionTicks: 21 * MINUTE_TICKS }),
      playbackSession({ id: 2, startedAt: '2026-12-02T18:10:00.000Z', endedAt: '2026-12-02T18:41:00.000Z', startPositionTicks: 20 * MINUTE_TICKS, endPositionTicks: 49 * MINUTE_TICKS, maxPositionTicks: 49 * MINUTE_TICKS }),
    ]),
    completed: true,
    completion: 0.98,
  };
}

describe('placeSessions', () => {
  const runtime = 60 * MINUTE_TICKS;
  const snap = 3 * MINUTE_TICKS; // 5 % de 60 min
  const minutes = (spans: WatchSpan[]) => spans.map(({ from, to, estimated }) => [from / MINUTE_TICKS, to / MINUTE_TICKS, estimated]);

  it('ramène au début un départ rattrapé de quelques minutes, puis colle la reprise à la lecture précédente', () => {
    const spans = placeSessions(
      [
        playbackSession({ id: 1, startPositionTicks: 1.3 * MINUTE_TICKS, endPositionTicks: 31 * MINUTE_TICKS, maxPositionTicks: 31 * MINUTE_TICKS }),
        playbackSession({ id: 2, startPositionTicks: 33 * MINUTE_TICKS, endPositionTicks: 58.7 * MINUTE_TICKS, maxPositionTicks: 58.7 * MINUTE_TICKS }),
      ],
      runtime,
      snap,
    );
    expect(minutes(spans)).toEqual([[0, 31, false], [31, 58.7, false]]);
  });

  it('place une lecture sans position à la suite de la précédente, sur son temps joué', () => {
    const spans = placeSessions(
      [
        playbackSession({ id: 1, startPositionTicks: null, endPositionTicks: null, maxPositionTicks: null, playDurationMs: 42 * MINUTE }),
        playbackSession({ id: 2, startPositionTicks: 44 * MINUTE_TICKS, endPositionTicks: 58.7 * MINUTE_TICKS, maxPositionTicks: 58.7 * MINUTE_TICKS }),
      ],
      runtime,
      snap,
    );
    expect(minutes(spans)).toEqual([[0, 42, true], [42, 58.7, false]]);
  });

  it('garde un départ lointain (reprise plus loin) et une reprise qui revient en arrière, borne à la durée', () => {
    const spans = placeSessions(
      [
        playbackSession({ id: 1, startPositionTicks: 10 * MINUTE_TICKS, endPositionTicks: 20 * MINUTE_TICKS, maxPositionTicks: 20 * MINUTE_TICKS }),
        playbackSession({ id: 2, startPositionTicks: 15 * MINUTE_TICKS, endPositionTicks: 70 * MINUTE_TICKS, maxPositionTicks: 70 * MINUTE_TICKS }),
      ],
      runtime,
      snap,
    );
    expect(minutes(spans)).toEqual([[10, 20, false], [15, 60, false]]);
  });
});

describe('mergeSpans', () => {
  it('fusionne les parties qui se touchent ou se chevauchent, garde les trous', () => {
    expect(mergeSpans([{ from: 20, to: 49 }, { from: 0, to: 21 }, { from: 52, to: 55 }, { from: 55, to: 58 }])).toEqual([
      { from: 0, to: 49 },
      { from: 52, to: 58 },
    ]);
  });
});

describe('WatchDialog', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ imports: [WatchDialog], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()] }),
  );
  afterEach(() => document.querySelectorAll('.p-dialog-mask').forEach((mask) => mask.remove()));

  async function open(watch: HistoryWatchDto, remainingMinutes = 10) {
    const fixture = TestBed.createComponent(WatchDialog);
    fixture.componentRef.setInput('watch', watch);
    // La requête des réglages tient l'application « occupée » : pas de whenStable avant de la servir.
    fixture.detectChanges();
    await tick();
    TestBed.inject(HttpTestingController)
      .expectOne('api/v1/settings/stats')
      .flush({ settings: { completionRemainingMinutes: remainingMinutes }, state: {} });
    await fixture.whenStable();
    await tick();
    return { fixture, dialog: document.querySelector<HTMLElement>('[role="dialog"]')! };
  }

  it('montre le média, les chiffres clés, la frise et une ligne par lecture, sans violation AXE', async () => {
    const { dialog } = await open(resumedWatch());
    const text = dialog.textContent!.replace(/\s+/g, ' ');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toContain('Série - Le froid');
    expect(text).toContain('Saison 1 · Épisode 2');
    expect(text).toContain('Alice');
    const headerTags = [...dialog.querySelectorAll('p-tag')].filter((tag) => !tag.closest('.session'));
    expect(headerTags.map((tag) => tag.textContent?.trim())).toEqual(['Terminé', 'Reprise · 2 lectures']);
    expect(text).toContain('1 h 24'); // temps regardé : 2 × 42 min
    expect(text).toContain('98 %');
    expect(dialog.querySelector('.completion-gauge__value--done')).not.toBeNull();
    // Frise : un seul segment pour les deux lectures (0 → 49 min), générique hachuré sur 10 min de 50 (20 %).
    const segments = [...dialog.querySelectorAll<HTMLElement>('.frise__segment')];
    expect(segments.map((segment) => [segment.style.left, segment.style.width])).toEqual([['0%', '98%']]);
    expect(dialog.querySelector<HTMLElement>('.frise__credits')?.style.width).toBe('20%');
    expect(dialog.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Parties regardées : 0:00 à 21:00, puis 20:00 à 49:00, sur 50:00');
    const sessions = [...dialog.querySelectorAll('.session')];
    expect(sessions).toHaveLength(2);
    // Horaires « jj/mm/aaaa, 00h00 à 00h00 » (heures selon le fuseau de la machine), puis les étiquettes.
    expect(sessions[1]?.querySelector('a')?.textContent?.trim()).toMatch(/^0[23]\/12\/2026, \d{2}h\d{2} à \d{2}h\d{2}$/);
    expect([...sessions[1]!.querySelectorAll('p-tag')].map((tag) => tag.textContent?.trim())).toEqual(['Salon', 'Jellyfin Web', 'Directe']);
    expect(sessions[1]?.textContent).not.toContain('→');
    // Le titre mène à la fiche de l'épisode (plus de bouton « Fiche de l'épisode » en bas).
    expect(dialog.querySelector('a[href="/series/' + 'd1'.padEnd(32, '0') + '/episodes/' + 'e1'.padEnd(32, '0') + '"]')?.textContent?.trim()).toBe('Série - Le froid');
    expect(dialog.textContent).not.toContain('Fiche de l’épisode');
    expect(dialog.querySelector('h2')?.textContent?.trim()).toBe('Lectures');
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it('film importé sans position : frise estimée depuis le début, pas de bouton de fiche', async () => {
    const imported = playbackSession({
      source: 'jellystat_import', startPositionTicks: null, endPositionTicks: null, maxPositionTicks: null, isEstimated: true, device: null,
      item: { id: 'f1'.padEnd(32, '0'), name: 'Film', type: 'Movie', indexNumber: null, parentIndexNumber: null, deleted: false }, series: null,
    });
    const { dialog } = await open({ ...historyWatch([imported]), completion: 0.84, completionEstimated: true });
    // 42 min jouées sur 50 : placées depuis le début.
    expect([...dialog.querySelectorAll<HTMLElement>('.frise__segment')].map((segment) => [segment.style.left, segment.style.width])).toEqual([['0%', '84%']]);
    expect(dialog.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Parties regardées : environ 0:00 à 42:00, sur 50:00');
    expect(dialog.textContent).toContain('≈ 84 %');
    expect(dialog.textContent).not.toContain('Fiche de l’épisode');
    expect([...dialog.querySelectorAll('.session p-tag')].map((tag) => tag.textContent?.trim())).toEqual(['Jellyfin Web', 'Directe']);
    expect(dialog.querySelector('h2')?.textContent?.trim()).toBe('Lecture');
  });

  it('masque le visionnage puis se ferme', async () => {
    const { fixture, dialog } = await open(resumedWatch());
    dialog.querySelector<HTMLButtonElement>('button[aria-label="Masquer"]')!.click();
    await tick();
    const request = TestBed.inject(HttpTestingController).expectOne('api/v1/history/hide');
    expect(request.request.body).toEqual({ ids: [1, 2], hidden: true });
    request.flush({ updated: 2 });
    await tick();
    expect(fixture.componentInstance.watch()).toBeNull();
  });
});
