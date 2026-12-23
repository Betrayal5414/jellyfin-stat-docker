import { TestBed } from '@angular/core/testing';
import type { ItemDetailResponse } from '@contracts';
import { movieDetail } from '../../../../testing/media-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { MediaHero, ageRating } from './media-hero';

describe('classification en badge', () => {
  it('traduit les codes français et garde les autres tels quels', () => {
    expect(ageRating('FR-TP')).toEqual({ label: 'TP', title: 'Tous publics', tone: 'all' });
    expect(ageRating('Tous publics')?.label).toBe('TP');
    expect(ageRating('FR-12')).toEqual({ label: '12', title: 'Déconseillé aux moins de 12 ans', tone: '12' });
    expect(ageRating('FR-18')?.tone).toBe('18');
    expect(ageRating('PG-13')).toEqual({ label: 'PG-13', title: 'Classification : PG-13', tone: 'other' });
    expect(ageRating(null)).toBeNull();
    expect(ageRating('  ')).toBeNull();
  });
});

describe('MediaHero', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [MediaHero], providers: provideTestOptimus() }));

  async function render(detail: ItemDetailResponse) {
    const fixture = TestBed.createComponent(MediaHero);
    fixture.componentRef.setInput('detail', detail);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('affiche le fond, l’affiche, le titre, les informations et les genres, sans violation AXE', async () => {
    const { element } = await render(movieDetail());
    expect(element.querySelector('h1')?.textContent).toBe('Film un');
    expect(element.querySelector('.hero__backdrop')?.getAttribute('src')).toContain('/Backdrop?width=1280&tag=fond');
    expect([...element.querySelectorAll('.hero__facts > span:not(.hero__dot):not(.hero__age):not(.hero__gauge)')].map((fact) => fact.textContent?.trim())).toEqual(['2023', '1 h 52']);
    // Classification en badge vert « TP » (Tous publics) ; note en jauge : 7 crans pleins, le 8e à 40 %.
    expect(element.querySelector('.hero__age')?.getAttribute('data-tone')).toBe('all');
    expect(element.querySelector('.hero__age')?.textContent).toContain('TP');
    const gauge = element.querySelector('.hero__gauge');
    expect(gauge?.getAttribute('aria-label')).toBe('Note du public : 7,4 sur 10');
    const cells = [...(gauge?.querySelectorAll('i') ?? [])].map((cell) => (cell as HTMLElement).style.getPropertyValue('--fill'));
    expect(cells.slice(6, 9).map((fill) => Math.round(parseFloat(fill)))).toEqual([100, 40, 0]);
    expect([...element.querySelectorAll('p-tag')].map((tag) => tag.textContent?.trim())).toEqual(['Drame', 'Comédie']);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('abandonne un fond qui ne se charge pas', async () => {
    const { fixture, element } = await render(movieDetail());
    element.querySelector('.hero__backdrop')?.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    expect(element.querySelector('.hero__backdrop')).toBeNull();
    expect(element.querySelector('.hero--plain')).not.toBeNull();
  });

  it('montre un média supprimé sans aucune image (critère de la phase 16)', async () => {
    const detail = movieDetail();
    detail.media = { ...detail.media, isPlaceholder: true, primaryImageTag: null };
    const { element } = await render(detail);
    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('.poster__fallback')).not.toBeNull();
    expect(element.textContent).toContain('Supprimé de Jellyfin');
    expect(await axeViolations(element)).toEqual([]);
  });
});
