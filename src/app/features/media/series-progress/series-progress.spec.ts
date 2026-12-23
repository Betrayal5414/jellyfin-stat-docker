import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { seriesEpisodes } from '../../../../testing/media-fixtures';
import { axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { SeriesProgress } from './series-progress';

describe('SeriesProgress', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [SeriesProgress], providers: [provideRouter([]), ...provideTestOptimus()] }));

  afterEach(() => vi.unstubAllGlobals());

  it('téléphone et tablette : une ligne par utilisateur, qui mène à sa fiche', async () => {
    stubPhone(true);
    const fixture = TestBed.createComponent(SeriesProgress);
    fixture.componentRef.setInput('progress', seriesEpisodes().progress);
    fixture.componentRef.setInput('episodeCount', 3);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('table')).toBeNull();
    const link = element.querySelector('li a');
    expect(link?.getAttribute('href')).toBe(`/utilisateurs/${'b2'.padEnd(32, '0')}`);
    const content = link?.textContent?.replace(/\s+/g, ' ');
    for (const part of ['Bruno', '2 / 3 épisodes vus', '1 terminé · 1 h 15', 'Saison 1 · Épisode 2 · ']) expect(content).toContain(part);
    expect(await axeViolations(element)).toEqual([]);

    fixture.componentRef.setInput('progress', []);
    await fixture.whenStable();
    expect(element.textContent).toContain('Personne n’a encore regardé cette série.');
  });

  it('donne la progression de chaque utilisateur, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(SeriesProgress);
    fixture.componentRef.setInput('progress', seriesEpisodes().progress);
    fixture.componentRef.setInput('episodeCount', 3);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const cells = [...element.querySelectorAll('tbody td')].map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim());
    expect(cells.slice(1, 4)).toEqual(['2 / 3', '1', '1 h 15']);
    expect(element.querySelector('tbody td a')?.textContent).toBe('Bruno');
    expect(cells[4]).toMatch(/^S1 · É2 · Épisode 2 /);
    expect(element.querySelector('p-progressbar')?.getAttribute('aria-valuenow')).toBe('67');
    expect(element.querySelector('a')?.getAttribute('href')).toBe(`/utilisateurs/${'b2'.padEnd(32, '0')}`);
    expect(await axeViolations(element)).toEqual([]);
  });
});
