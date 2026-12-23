import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../testing/test-helpers';
import { ThemeService } from '../../core/theme/theme.service';
import { ThemeToggle } from './theme-toggle';

describe('ThemeToggle', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [ThemeToggle], providers: provideTestOptimus() });
  });

  it('propose le thème clair depuis le thème sombre, puis l’inverse', async () => {
    const fixture = TestBed.createComponent(ThemeToggle);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const button = element.querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBe('Passer au thème clair');
    expect(await axeViolations(element)).toEqual([]);

    button.click();
    await fixture.whenStable();
    expect(TestBed.inject(ThemeService).mode()).toBe('light');
    expect(button.getAttribute('aria-label')).toBe('Passer au thème sombre');
  });
});
