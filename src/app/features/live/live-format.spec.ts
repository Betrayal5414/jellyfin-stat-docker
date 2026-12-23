import { liveSession } from '../../../testing/live-fixtures';
import { convertedAudio, convertedVideo, liveDevice, livePercent, livePosition, liveSubtitle, liveTitle, streamParts } from './live-format';

const TRANSCODING = {
  videoCodec: 'h264', audioCodec: 'aac', container: 'ts', bitrate: 3_619_539, width: 1920, height: 1080, audioChannels: 2,
  isVideoDirect: false, isAudioDirect: false, hardwareAcceleration: 'none', reasons: ['AudioCodecNotSupported'],
};
const MOVIE = { ...liveSession().item, name: 'Dune', type: 'Movie', productionYear: 2024 };

describe('mise en forme des lectures en cours', () => {
  it('compose le titre et la ligne du dessous d’un épisode et d’un film', () => {
    expect(liveTitle(liveSession())).toBe('Severance - Le froid');
    expect(liveSubtitle(liveSession())).toBe('Saison 1 · Épisode 1');
    expect(liveTitle(liveSession({ series: null, item: MOVIE }))).toBe('Dune (2024)');
    expect(liveSubtitle(liveSession({ series: null, item: MOVIE }))).toBe('Film');
  });

  it('donne la progression, ou rien sans durée connue', () => {
    expect(livePercent(liveSession())).toBe(25);
    expect(livePosition(liveSession())).toBe('15:00 / 1:00:00');
    const unknown = liveSession({ positionTicks: null, item: { ...liveSession().item, runtimeTicks: null } });
    expect(livePercent(unknown)).toBeNull();
    expect(livePosition(unknown)).toBe('—');
  });

  it('nomme l’appareil, avec ou sans la version de l’application', () => {
    expect(liveDevice(liveSession())).toBe('Salon · Jellyfin Android TV');
    expect(liveDevice(liveSession(), true)).toBe('Salon · Jellyfin Android TV 0.19.7');
    expect(liveDevice(liveSession({ device: { id: null, name: null, client: null, appVersion: null } }))).toBe('');
  });

  it('découpe le libellé d’une piste en pastilles', () => {
    expect(streamParts('Français - Dolby Digital+ - 5.1 - Par défaut')).toEqual(['Français', 'Dolby Digital+', '5.1', 'Par défaut']);
    expect(streamParts(null)).toEqual([]);
  });

  it('retire le titre de piste qui répète la langue, en anglais ou en français', () => {
    expect(streamParts('Français - French - Dolby Digital+ - 5.1 - Par défaut')).toEqual(['Français', 'Dolby Digital+', '5.1', 'Par défaut']);
    expect(streamParts('Français Forced - French - Malentendants - Par défaut - Forcé - SUBRIP')).toEqual(['Français Forced', 'Malentendants', 'Par défaut', 'Forcé', 'SUBRIP']);
    expect(streamParts('Anglais - English - AAC - Stéréo')).toEqual(['Anglais', 'AAC', 'Stéréo']);
    expect(streamParts('Japonais - japonais - AAC')).toEqual(['Japonais', 'AAC']);
    // Langue non reconnue ou titre différent : rien n'est retiré.
    expect(streamParts('Klingon - Klingon - AAC')).toEqual(['Klingon', 'Klingon', 'AAC']);
    expect(streamParts('Français - VFQ - AC3')).toEqual(['Français', 'VFQ', 'AC3']);
  });

  it('décrit les pistes converties, et seulement elles', () => {
    expect(convertedVideo(TRANSCODING)).toBe('H264 1920×1080');
    expect(convertedAudio(TRANSCODING)).toBe('AAC 2 canaux');
    expect(convertedVideo({ ...TRANSCODING, isVideoDirect: true })).toBeNull();
    expect(convertedAudio(null)).toBeNull();
  });
});
