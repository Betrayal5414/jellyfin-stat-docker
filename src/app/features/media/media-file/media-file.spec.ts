import { TestBed } from '@angular/core/testing';
import type { MediaStreamDto } from '@contracts';
import { movieDetail } from '../../../../testing/media-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { codecLabel, rangeLabel, resolutionLabel } from '../../../shared/pipes/format';
import { MediaFile, trackTitle } from './media-file';

describe('MediaFile', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [MediaFile], providers: provideTestOptimus() }));

  async function render(file = movieDetail().file!) {
    const fixture = TestBed.createComponent(MediaFile);
    fixture.componentRef.setInput('file', file);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('montre l’essentiel en pastilles, les pistes avec leur langue et le nom du fichier, sans violation AXE', async () => {
    const element = await render();
    const badges = [...element.querySelectorAll('ul[aria-label="Caractéristiques du fichier"] li')];
    expect(badges.map((badge) => badge.getAttribute('title'))).toEqual(['Résolution', 'Codec vidéo', 'Plage dynamique', 'Conteneur', 'Définition', 'Taille', 'Débit']);
    expect(badges.map((badge) => badge.textContent?.replace(/^.* : /, '').trim())).toEqual(['1080p', 'HEVC', 'SDR', 'MKV', '1920 × 872', '2,5 Go', '3,1 Mbit/s']);
    // Une seule piste vidéo : décrite par les pastilles, pas listée.
    expect([...element.querySelectorAll('h3')].map((title) => title.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['Audio · 2', 'Sous-titres · 1']);
    const tracks = [...element.querySelectorAll('h3 + ul li')].map((line) => line.textContent?.replace(/\s+/g, ' ').trim());
    expect(tracks).toEqual(['FRA, VFF - French - HE-AAC - 5.1, Par défaut', 'ENG, VO - English - AAC - 5.1', 'FRA, Français - SUBRIP, Externe']);
    expect(element.textContent).toContain('Film un (2023).mkv');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('écrit résolution, codec et plage dynamique en clair', () => {
    expect(resolutionLabel(1918, 802)).toBe('1080p');
    expect(resolutionLabel(3840, 1600)).toBe('4K');
    expect(resolutionLabel(1280, 536)).toBe('720p');
    expect(resolutionLabel(720, 480)).toBe('480p');
    expect(resolutionLabel(null, 480)).toBeNull();
    expect(codecLabel('hevc')).toBe('HEVC');
    expect(codecLabel('h264')).toBe('H.264');
    expect(codecLabel('prores')).toBe('PRORES');
    expect(rangeLabel('HDR10Plus')).toBe('HDR10+');
    expect(rangeLabel('DOVIWithHDR10')).toBe('Dolby Vision · HDR10');
    expect(rangeLabel(null)).toBeNull();
  });

  it('retire du titre d’une piste les mentions affichées en étiquettes', () => {
    const stream: MediaStreamDto = { type: 'Audio', title: '', language: 'fra', codec: 'eac3', isDefault: true, isExternal: false, videoRange: null, channels: 6 };
    expect(trackTitle({ ...stream, title: 'VF - French - Dolby Digital - 5.1 - Par défaut' })).toBe('VF - French - Dolby Digital - 5.1');
    expect(trackTitle({ ...stream, title: 'Forcés - French - Par défaut - SUBRIP' })).toBe('Forcés - French - SUBRIP');
    expect(trackTitle({ ...stream, title: 'Par défaut' })).toBe('Par défaut');
  });
});
