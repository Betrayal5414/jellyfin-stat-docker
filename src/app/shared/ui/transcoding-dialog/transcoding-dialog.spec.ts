import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { MediaFileDto, PlaybackSessionDto, TranscodingDto } from '@contracts';
import { playbackSession } from '../../../../testing/history-fixtures';
import { axeViolations, provideTestOptimus, stubPhone, stubResizeObserver } from '../../../../testing/test-helpers';
import { TranscodingDialog, channelsLabel, conversionSummary, directRows, dominantMethod, missingDetail, shownSessions, transcodingRows } from './transcoding-dialog';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Lecture 8753 de la base de développement : vidéo copiée, audio converti. */
const AUDIO_ONLY: TranscodingDto = {
  videoCodec: 'hevc', audioCodec: 'aac', container: 'mp4', bitrate: 8_205_540, width: 1920, height: 1080, audioChannels: 6,
  isVideoDirect: true, isAudioDirect: false, hardwareAcceleration: 'none', reasons: ['AudioCodecNotSupported'],
};

const FILE: MediaFileDto = {
  fileName: 'episode.mkv', sizeBytes: 3_000_000_000, bitrate: 8_600_000, container: 'mkv', width: 1920, height: 1080,
  streams: [
    { type: 'Video', title: '1080p HEVC', language: null, codec: 'hevc', isDefault: true, isExternal: false, videoRange: 'SDR', channels: null },
    { type: 'Audio', title: 'Anglais - AAC - Stéréo', language: 'eng', codec: 'aac', isDefault: false, isExternal: false, videoRange: null, channels: 2 },
    { type: 'Audio', title: 'Français - EAC3 - 5.1', language: 'fre', codec: 'eac3', isDefault: true, isExternal: false, videoRange: null, channels: 6 },
    { type: 'Subtitle', title: 'Français', language: 'fre', codec: 'PGSSUB', isDefault: false, isExternal: false, videoRange: null, channels: null },
  ],
};

describe('transcodingRows', () => {
  it('compare le fichier (pistes par défaut) et ce qui a été envoyé', () => {
    expect(transcodingRows(AUDIO_ONLY, FILE)).toEqual([
      { label: 'Vidéo', source: 'HEVC 1080p SDR', sent: 'HEVC 1080p', status: 'plain' },
      { label: 'Audio', source: 'EAC3 5.1', sent: 'AAC 5.1', status: 'converted' },
      { label: 'Conteneur', source: 'MKV', sent: 'MP4', status: 'converted' },
      { label: 'Débit', source: '8,6 Mbit/s', sent: '8,2 Mbit/s', status: 'plain' },
    ]);
  });

  it('sous-titres incrustés, accélération matérielle, fichier inconnu', () => {
    const rows = transcodingRows({ ...AUDIO_ONLY, videoCodec: 'h264', isVideoDirect: false, hardwareAcceleration: 'qsv', reasons: ['SubtitleCodecNotSupported'] }, null);
    expect(rows.map((row) => [row.label, row.source, row.sent, row.status])).toEqual([
      ['Vidéo', null, 'H.264 1080p', 'converted'],
      ['Audio', null, 'AAC 5.1', 'converted'],
      ['Sous-titres', null, "Incrustés dans l'image", 'converted'],
      ['Conteneur', null, 'MP4', 'plain'],
      ['Débit', null, '8,2 Mbit/s', 'plain'],
      ['Accélération', null, 'QSV', 'plain'],
    ]);
  });
});

describe('directRows', () => {
  it('lecture directe : les deux colonnes identiques', () => {
    expect(directRows(FILE).map((row) => [row.label, row.source, row.sent])).toEqual([
      ['Vidéo', 'HEVC 1080p SDR', 'HEVC 1080p SDR'],
      ['Audio', 'EAC3 5.1', 'EAC3 5.1'],
      ['Conteneur', 'MKV', 'MKV'],
      ['Débit', '8,6 Mbit/s', '8,6 Mbit/s'],
    ]);
  });
});

describe('shownSessions', () => {
  const CHROME = { id: 'chrome', name: 'Chrome' };
  const TV = { id: 'tv', name: 'Salon' };
  const PHONE = { id: 'phone', name: 'Pixel' };
  const ids = (sessions: PlaybackSessionDto[]) => shownSessions(sessions).map((session) => session.id);

  it('un seul appareil : la dernière lecture de la méthode qui l’emporte', () => {
    expect(ids([
      playbackSession({ id: 1, device: CHROME, playMethod: 'Transcode' }),
      playbackSession({ id: 2, device: CHROME, playMethod: 'Transcode' }),
      playbackSession({ id: 3, device: CHROME, playMethod: 'DirectPlay' }),
    ])).toEqual([2]);
    expect(dominantMethod([playbackSession({ playMethod: 'DirectPlay' }), playbackSession({ playMethod: 'DirectStream' })])).toBe('DirectStream');
  });

  it('un seul appareil en transcodage, les autres en direct : sa dernière lecture transcodée', () => {
    expect(ids([
      playbackSession({ id: 1, device: CHROME, playMethod: 'Transcode' }),
      playbackSession({ id: 2, device: TV, playMethod: 'DirectPlay' }),
    ])).toEqual([1]);
  });

  it('plusieurs appareils en transcodage : la dernière de chacun (onglets), sans les appareils en direct', () => {
    expect(ids([
      playbackSession({ id: 1, device: CHROME, playMethod: 'Transcode' }),
      playbackSession({ id: 2, device: PHONE, playMethod: 'Transcode' }),
      playbackSession({ id: 3, device: TV, playMethod: 'DirectPlay' }),
      playbackSession({ id: 4, device: CHROME, playMethod: 'Transcode' }),
    ])).toEqual([2, 4]);
  });

  it('plusieurs appareils tous en direct : la dernière lecture seulement', () => {
    expect(ids([
      playbackSession({ id: 1, device: CHROME, playMethod: 'DirectPlay' }),
      playbackSession({ id: 2, device: TV, playMethod: 'DirectPlay' }),
    ])).toEqual([2]);
  });
});

describe('textes', () => {
  it('canaux audio lisibles', () => {
    expect([1, 2, 6, 8, 4, null].map(channelsLabel)).toEqual(['mono', 'stéréo', '5.1', '7.1', '4 canaux', null]);
  });

  it('résume ce qui a été converti', () => {
    expect(conversionSummary(AUDIO_ONLY)).toBe("Jellyfin a converti le son pour ce lecteur ; l'image est transmise telle quelle.");
    expect(conversionSummary({ ...AUDIO_ONLY, isVideoDirect: false })).toBe("Jellyfin a converti l'image et le son pour ce lecteur.");
    expect(conversionSummary({ ...AUDIO_ONLY, isAudioDirect: true })).toBe("Jellyfin a seulement changé le conteneur : l'image et le son sont transmis tels quels.");
  });

  it('explique l’absence de détail selon l’origine de la lecture', () => {
    expect(missingDetail(playbackSession({ source: 'jellystat_import' }))).toBe('Lecture importée de Jellystat sans ce détail.');
    expect(missingDetail(playbackSession({ source: 'websocket' }))).toBe("Jellyfin ne l'a pas envoyé pendant la lecture.");
  });
});

describe('TranscodingDialog', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ imports: [TranscodingDialog], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ...provideTestOptimus()] }),
  );
  afterEach(() => {
    vi.unstubAllGlobals();
    document.querySelectorAll('.p-dialog-mask').forEach((mask) => mask.remove());
  });

  async function open(sessions: PlaybackSessionDto[], file: MediaFileDto | null) {
    const fixture = TestBed.createComponent(TranscodingDialog);
    fixture.componentRef.setInput('sessions', sessions);
    fixture.detectChanges();
    await tick();
    TestBed.inject(HttpTestingController).expectOne(`api/v1/items/${'e1'.padEnd(32, '0')}`).flush({ file });
    await fixture.whenStable();
    await tick();
    return document.querySelector<HTMLElement>('[role="dialog"]')!;
  }

  it('une lecture : raison, phrase, tableau avant / après, sans violation AXE', async () => {
    const dialog = await open([playbackSession({ playMethod: 'Transcode', transcoding: AUDIO_ONLY })], FILE);
    const text = dialog.textContent!.replace(/\s+/g, ' ');
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('Transcodage');
    expect(text).toContain('Série - Le froid');
    // Jour selon la langue et heure selon le fuseau de la machine de test.
    expect(text).toMatch(/Alice · .+ 2026, \d{2}:\d{2} · Salon \(Jellyfin Web\)/);
    expect(text).toContain('Codec audio non pris en charge');
    expect(text).toContain('Jellyfin a converti le son');
    const cells = (row: Element) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent!.replace(/\s+/g, ' ').trim());
    const rows = [...dialog.querySelectorAll('tbody tr')].map(cells);
    expect(rows[0]).toEqual(['Vidéo', 'HEVC 1080p SDR', 'HEVC 1080p']);
    expect(rows[1]).toEqual(['Audio', 'EAC3 5.1', 'AAC 5.1']);
    expect(dialog.querySelectorAll('tbody tr')[1]!.querySelector('p-tag')?.textContent?.trim()).toBe('AAC 5.1');
    expect(dialog.querySelectorAll('tbody tr')[0]!.querySelector('p-tag')).toBeNull();
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it('téléphone : tableau resserré, titres courts et valeurs converties en texte', async () => {
    stubPhone(true);
    const dialog = await open([playbackSession({ playMethod: 'Transcode', transcoding: AUDIO_ONLY })], FILE);
    expect([...dialog.querySelectorAll('thead th')].map((cell) => cell.textContent!.trim())).toEqual(['Piste', 'Origine', 'Envoyé']);
    expect(dialog.querySelector<HTMLElement>('table')!.style.minWidth).toBe('');
    const audio = dialog.querySelectorAll('tbody tr')[1]!;
    expect(audio.querySelector('p-tag')).toBeNull();
    expect([...audio.querySelectorAll('td')].map((cell) => cell.textContent!.trim())).toEqual(['EAC3 5.1', 'AAC 5.1']);
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it('lecture directe : message vert et tableau identique des deux côtés', async () => {
    const dialog = await open([playbackSession()], FILE);
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('Lecture directe');
    expect(dialog.textContent).toContain("Le fichier est envoyé tel quel au lecteur");
    const rows = [...dialog.querySelectorAll('tbody tr')].map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent!.trim()));
    expect(rows[0]).toEqual(['HEVC 1080p SDR', 'HEVC 1080p SDR']);
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it('plusieurs appareils en transcodage : un onglet par appareil, sans violation AXE', async () => {
    stubResizeObserver(); // onglets défilants d'Optimus
    const dialog = await open(
      [
        playbackSession({ id: 1, device: { id: 'chrome', name: 'Chrome' }, playMethod: 'Transcode', transcoding: AUDIO_ONLY }),
        playbackSession({ id: 2, device: { id: 'tv', name: 'Salon' }, playMethod: 'DirectPlay' }),
        playbackSession({ id: 3, device: { id: 'phone', name: 'Pixel' }, playMethod: 'Transcode', transcoding: null, source: 'jellystat_import' }),
      ],
      FILE,
    );
    const tabs = [...dialog.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent!.replace(/\s+/g, ' ').trim());
    expect(tabs).toEqual(['Chrome Transcodage', 'Pixel Transcodage']);
    expect(dialog.textContent).toContain('3 lectures');
    expect(dialog.textContent).toContain('dernière lecture sur cet appareil');
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it('transcodage sans détail : le message le dit, pas de tableau', async () => {
    const dialog = await open([playbackSession({ playMethod: 'Transcode', transcoding: null, source: 'jellystat_import' })], null);
    expect(dialog.textContent).toContain("Jellyfin n'a pas donné la raison de cette conversion.");
    expect(dialog.textContent).toContain('Lecture importée de Jellystat sans ce détail.');
    expect(dialog.querySelector('table')).toBeNull();
  });
});
