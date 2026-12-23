import { describe, expect, it } from 'vitest';
import { fileNameOf, firstBackdropTag, parseMediaStreams } from '../../../src/services/catalog/item-detail.js';

describe('fiche d’un média', () => {
  it('ne garde que le nom du fichier, jamais son dossier', () => {
    expect(fileNameOf('/home/compte/medias/Films/Film (2023).mkv')).toBe('Film (2023).mkv');
    expect(fileNameOf('D:\\Medias\\Film.mp4')).toBe('Film.mp4');
    expect(fileNameOf('Film.mkv')).toBe('Film.mkv');
    expect(fileNameOf(null)).toBeNull();
    expect(fileNameOf('/dossier/')).toBeNull();
  });

  it('décrit les pistes à partir du MediaStreams de Jellyfin', () => {
    const json = JSON.stringify([
      { Type: 'Video', Codec: 'hevc', DisplayTitle: '1080p HEVC SDR', IsDefault: true, Width: 1920, Height: 872, VideoRange: 'HDR', VideoRangeType: 'HDR10' },
      { Type: 'Audio', Codec: 'aac', Language: 'fra', DisplayTitle: 'VFF - French - AAC - 5.1', IsDefault: true, Channels: 6 },
      { Type: 'Subtitle', Codec: 'srt', Language: 'eng', Title: 'Anglais', IsExternal: true },
      'invalide',
      { Codec: 'mjpeg' },
    ]);
    expect(parseMediaStreams(json)).toEqual([
      { type: 'Video', title: '1080p HEVC SDR', language: null, codec: 'hevc', isDefault: true, isExternal: false, videoRange: 'HDR10', channels: null },
      { type: 'Audio', title: 'VFF - French - AAC - 5.1', language: 'fra', codec: 'aac', isDefault: true, isExternal: false, videoRange: null, channels: 6 },
      { type: 'Subtitle', title: 'Anglais', language: 'eng', codec: 'srt', isDefault: false, isExternal: true, videoRange: null, channels: null },
      { type: 'Other', title: 'mjpeg', language: null, codec: 'mjpeg', isDefault: false, isExternal: false, videoRange: null, channels: null },
    ]);
    // Plage dynamique : VideoRangeType d'abord, VideoRange à défaut ; « Unknown » ne dit rien.
    expect(parseMediaStreams(JSON.stringify([{ Type: 'Video', VideoRange: 'SDR' }]))[0]?.videoRange).toBe('SDR');
    expect(parseMediaStreams(JSON.stringify([{ Type: 'Video', VideoRangeType: 'Unknown' }]))[0]?.videoRange).toBeNull();
    expect(parseMediaStreams(null)).toEqual([]);
    expect(parseMediaStreams('{pas du json')).toEqual([]);
  });

  it('trouve le premier fond d’écran (liste dans Jellyfin)', () => {
    expect(firstBackdropTag(JSON.stringify({ Primary: 'a', Backdrop: ['b1', 'b2'] }))).toBe('b1');
    expect(firstBackdropTag(JSON.stringify({ Backdrop: 'b' }))).toBe('b');
    expect(firstBackdropTag(JSON.stringify({ Primary: 'a' }))).toBeNull();
    expect(firstBackdropTag(JSON.stringify({ Backdrop: [] }))).toBeNull();
    expect(firstBackdropTag(null)).toBeNull();
  });
});
