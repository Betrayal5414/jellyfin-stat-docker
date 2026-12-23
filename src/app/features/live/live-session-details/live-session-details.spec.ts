import { TestBed } from '@angular/core/testing';
import type { LiveSessionDto } from '@contracts';
import { liveSession } from '../../../../testing/live-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { LiveSessionDetails } from './live-session-details';

const TRANSCODING = {
  videoCodec: 'h264', audioCodec: 'aac', container: 'ts', bitrate: 3_619_539, width: 1920, height: 1080, audioChannels: 2,
  isVideoDirect: true, isAudioDirect: false, hardwareAcceleration: 'none', reasons: ['AudioCodecNotSupported', 'RaisonFuture'],
};

describe('LiveSessionDetails', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [LiveSessionDetails], providers: provideTestOptimus() }));

  async function render(session: LiveSessionDto) {
    const fixture = TestBed.createComponent(LiveSessionDetails);
    fixture.componentRef.setInput('session', session);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const rows = Object.fromEntries(
      [...element.querySelectorAll('dl > div')].map((row) => [
        row.querySelector('dt')?.textContent?.trim(),
        [...row.querySelectorAll('li')].map((pill) => pill.textContent?.trim()),
      ]),
    );
    return { element, rows };
  }

  it('range la session et les pistes en pastilles, sans violation AXE', async () => {
    const { element, rows } = await render(liveSession({ streams: { video: '1080p H264 SDR', audio: 'Français - AC3 - 5.1', subtitle: 'Français - SUBRIP' } }));
    expect(Object.keys(rows)).toEqual(['Session', 'Vidéo', 'Audio', 'Sous-titres']);
    expect(rows['Session']?.[0]).toBe('Salon · Jellyfin Android TV 0.19.7');
    expect(rows['Session']?.[1]).toMatch(/^Commencée à \d\d:\d\d$/);
    expect(rows['Session']).toHaveLength(2);
    expect(rows['Vidéo']).toEqual(['1080p H264 SDR']);
    expect(rows['Audio']).toEqual(['Français', 'AC3', '5.1']);
    expect(rows['Sous-titres']).toEqual(['Français', 'SUBRIP']);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('montre les pistes converties et les raisons du transcodage', async () => {
    const { element, rows } = await render(liveSession({ state: 'paused', playMethod: 'Transcode', transcoding: TRANSCODING }));
    expect(rows['Vidéo']).toEqual(['1080p H264 SDR']);
    expect(rows['Audio']).toEqual(['Français', 'AC3', '5.1', 'Converti en AAC 2 canaux']);
    expect(rows['Transcodage']).toEqual(['Envoyé en TS', '3,6 Mbit/s']);
    expect(element.textContent).toContain('Raison : codec audio non pris en charge, RaisonFuture');
    expect(await axeViolations(element)).toEqual([]);
  });
});
