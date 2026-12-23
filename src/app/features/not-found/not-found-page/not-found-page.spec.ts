import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { NotFoundPage } from './not-found-page';

describe('NotFoundPage', () => {
  it('propose de revenir au tableau de bord, sans violation AXE', async () => {
    TestBed.configureTestingModule({ imports: [NotFoundPage], providers: [provideRouter([]), ...provideTestOptimus()] });
    const fixture = TestBed.createComponent(NotFoundPage);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('h1')?.textContent).toBe('Page introuvable');
    const link = element.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/');
    expect(link?.textContent).toContain('Revenir au tableau de bord');
    expect(await axeViolations(element)).toEqual([]);
  });
});
