import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { PRIMARY_PALETTES, SURFACE_PALETTES } from '../../../core/theme/palettes';
import { ThemeService } from '../../../core/theme/theme.service';
import { ThemeSwatches } from './theme-swatches';

describe('ThemeSwatches', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [ThemeSwatches], providers: provideTestOptimus() });
  });

  async function render(name: string) {
    const fixture = TestBed.createComponent(ThemeSwatches);
    fixture.componentRef.setInput('name', name);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('présente les couleurs et les surfaces dans deux groupes nommés d’après le préfixe, sans violation AXE', async () => {
    const { element } = await render('essai');
    expect(element.querySelectorAll('input[name="essai-primary"]')).toHaveLength(PRIMARY_PALETTES.length);
    expect(element.querySelectorAll('input[name="essai-surface"]')).toHaveLength(SURFACE_PALETTES.length);
    expect([...element.querySelectorAll('legend')].map((legend) => legend.textContent?.trim())).toEqual(['Couleur', 'Surface']);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('applique aussitôt la couleur choisie', async () => {
    const { fixture, element } = await render('essai');
    element.querySelector<HTMLInputElement>('input[name="essai-primary"][value="teal"]')!.click();
    await fixture.whenStable();
    expect(TestBed.inject(ThemeService).primary()).toBe('teal');
  });

  it('masque couleur et surface avec un thème d’éditeur, et propose ses accents s’il en a', async () => {
    const theme = TestBed.inject(ThemeService);
    theme.selectTheme('dracula');
    const { fixture, element } = await render('essai');
    expect(element.querySelector('p-fieldset')).toBeNull();

    theme.selectTheme('catppuccin');
    await fixture.whenStable();
    const accents = element.querySelectorAll<HTMLInputElement>('input[name="essai-accent"]');
    expect([...accents].map((input) => input.getAttribute('aria-label'))).toEqual(['Mauve', 'Peach', 'Sky', 'Red', 'Green']);
    expect(element.querySelector('input[name="essai-surface"]')).toBeNull();
    element.querySelector<HTMLInputElement>('input[name="essai-accent"][value="peach"]')!.click();
    await fixture.whenStable();
    expect(theme.editorAccent()).toBe('peach');
    expect(await axeViolations(element)).toEqual([]);
  });
});
