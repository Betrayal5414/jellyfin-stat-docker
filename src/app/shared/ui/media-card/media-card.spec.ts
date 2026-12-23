import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { StatsMediaRefDto } from '@contracts';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { MediaCard } from './media-card';

const media = (overrides: Partial<StatsMediaRefDto> = {}): StatsMediaRefDto => ({
  id: 'c1'.padEnd(32, '0'), name: 'Film un', type: 'Movie', seriesId: null, indexNumber: null, parentIndexNumber: null, productionYear: 2023,
  primaryImageTag: 'abc', primaryBlurhash: null, isPlaceholder: false, archived: false, ...overrides,
});

describe('MediaCard', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [MediaCard], providers: [provideRouter([]), ...provideTestOptimus()] }));

  async function render(value: StatsMediaRefDto, meta = '') {
    const fixture = TestBed.createComponent(MediaCard);
    fixture.componentRef.setInput('media', value);
    fixture.componentRef.setInput('meta', meta);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('affiche l’affiche, le titre lié à la fiche, l’année et les chiffres, sans violation AXE', async () => {
    const element = await render(media(), '2 visionnages');
    expect(element.querySelector('img')?.getAttribute('src')).toContain('images/items/c1');
    expect(element.querySelector('a')?.getAttribute('href')).toBe(`/films/${'c1'.padEnd(32, '0')}`);
    expect([...element.querySelectorAll('.card__meta span')].map((part) => part.textContent)).toEqual(['2023', '2 visionnages']);
    expect(element.querySelector('p-tag')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('met l’affiche en avant au survol de la vignette, et seulement pendant le survol', async () => {
    const fixture = TestBed.createComponent(MediaCard);
    fixture.componentRef.setInput('media', media());
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const poster = () => host.querySelector('.poster');
    expect(poster()?.classList).not.toContain('poster--highlighted');
    host.dispatchEvent(new MouseEvent('mouseenter'));
    await fixture.whenStable();
    expect(poster()?.classList).toContain('poster--highlighted');
    host.dispatchEvent(new MouseEvent('mouseleave'));
    await fixture.whenStable();
    expect(poster()?.classList).not.toContain('poster--highlighted');
  });

  it('montre un média supprimé avec une affiche neutre, sans requête d’image (critère de la phase 16)', async () => {
    const element = await render(media({ isPlaceholder: true, primaryImageTag: null, productionYear: null }));
    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('.poster__fallback')).not.toBeNull();
    expect(element.querySelector('p-tag')?.textContent?.trim()).toBe('Supprimé');
    expect(await axeViolations(element)).toEqual([]);
  });
});
