import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PlaybackSessionDto, TranscodingDto } from '@contracts';
import { playbackSession } from '../../../../testing/history-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { MethodTag, methodSummary } from './method-tag';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const AUDIO_ONLY: TranscodingDto = {
  videoCodec: 'hevc', audioCodec: 'aac', container: 'mp4', bitrate: 8_205_540, width: 1920, height: 1080, audioChannels: 6,
  isVideoDirect: true, isAudioDirect: false, hardwareAcceleration: 'none', reasons: ['AudioCodecNotSupported'],
};

describe('methodSummary', () => {
  const methodOf = (...methods: (string | null)[]) => methodSummary(methods.map((playMethod, index) => playbackSession({ id: index + 1, playMethod }))).label;

  it('ignore les lectures sans méthode connue (rattrapage)', () => {
    expect(methodOf('Transcode', null)).toBe('Transcodage');
    expect(methodOf(null, 'DirectPlay')).toBe('Directe');
    expect(methodOf(null, null)).toBe('—');
  });

  it('la méthode la plus lourde l’emporte, jamais « Plusieurs »', () => {
    expect(methodOf('DirectPlay', 'Transcode', 'DirectStream')).toBe('Transcodage');
    expect(methodOf('DirectPlay', 'DirectStream')).toBe('Flux direct');
    expect(methodOf('DirectPlay', 'DirectPlay')).toBe('Directe');
    expect(methodSummary([playbackSession({ playMethod: 'Transcode' })]).severity).toBe('warn');
  });
});

describe('MethodTag', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ imports: [MethodTag], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()] }),
  );
  afterEach(() => document.querySelectorAll('.p-dialog-mask').forEach((mask) => mask.remove()));

  async function render(sessions: PlaybackSessionDto[]) {
    const fixture = TestBed.createComponent(MethodTag);
    fixture.componentRef.setInput('sessions', sessions);
    await fixture.whenStable();
    return fixture;
  }

  it('méthode inconnue : simple étiquette, sans bouton', async () => {
    const fixture = await render([playbackSession({ playMethod: null })]);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('button')).toBeNull();
    expect(host.textContent?.trim()).toBe('—');
  });

  it('lecture directe : cliquable aussi', async () => {
    const fixture = await render([playbackSession()]);
    const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
    expect(button.textContent?.trim()).toBe('Directe');
    expect(button.getAttribute('aria-label')).toBe('Directe : voir le détail');
  });

  it('transcodage : bouton qui ouvre le détail, puis rend le focus à la fermeture, sans violation AXE', async () => {
    const fixture = await render([playbackSession({ playMethod: 'Transcode', transcoding: AUDIO_ONLY })]);
    const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBe('Transcodage : voir le détail');
    expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    expect(await axeViolations(fixture.nativeElement)).toEqual([]);

    button.click();
    fixture.detectChanges();
    await tick();
    TestBed.inject(HttpTestingController).expectOne(`api/v1/items/${'e1'.padEnd(32, '0')}`).flush({ file: null });
    await fixture.whenStable();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Codec audio non pris en charge');
    expect(button.getAttribute('aria-expanded')).toBe('true');

    dialog.querySelector<HTMLButtonElement>('button[aria-label="Fermer"]')!.click();
    // Fin de l'animation de fermeture (Optimus émet onHide après elle).
    for (let attempt = 0; attempt < 20 && document.querySelector('[role="dialog"]'); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      fixture.detectChanges();
    }
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });
});
