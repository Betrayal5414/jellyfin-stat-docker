import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { axeViolations, provideTestOptimus } from '../../../testing/test-helpers';
import { THEME_STORAGE_KEY, ThemeService } from '../../core/theme/theme.service';
import { DEFAULT_MENU_THEMES, UI_THEMES } from '../../core/theme/ui-themes';
import { ThemePalette } from './theme-palette';

describe('ThemePalette', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [ThemePalette], providers: [...provideTestOptimus(), provideRouter([])] });
  });

  async function open() {
    const fixture = TestBed.createComponent(ThemePalette);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    element.querySelector<HTMLButtonElement>('button[aria-label="Apparence"]')!.click();
    await fixture.whenStable();
    // Le panneau est attaché au <body>.
    const panel = document.body.querySelector<HTMLElement>('[role="dialog"][aria-label="Apparence"]')!;
    return { fixture, element, panel };
  }

  const themes = (panel: HTMLElement) => [...panel.querySelectorAll<HTMLButtonElement>('button.theme')];
  const names = (panel: HTMLElement) => themes(panel).map((button) => button.textContent?.replace('Aa', '').trim());

  afterEach(() => document.body.querySelectorAll('.p-popover').forEach((node) => node.remove()));

  it('propose les trois modes et les thèmes du menu, Twilight en cours, sans violation AXE', async () => {
    const { panel } = await open();
    expect(panel).not.toBeNull();
    expect([...panel.querySelectorAll('[role="group"] [role="button"], [role="group"] button')].slice(0, 3).map((button) => button.textContent?.trim())).toEqual(['Clair', 'Sombre', 'Système']);
    expect(names(panel)).toEqual(['Twilight', 'Forest', 'Ocean', 'Seafoam', 'Desert', 'Raspberry', 'Dracula', 'Nord']);
    expect(DEFAULT_MENU_THEMES).toHaveLength(8);
    expect(themes(panel).find((button) => button.getAttribute('aria-current') === 'true')?.textContent).toContain('Twilight');
    expect(panel.querySelector('a[href="/parametres?onglet=apparence"]')?.textContent).toContain('Choisir les thèmes du menu');
    expect(await axeViolations(panel)).toEqual([]);
  });

  it('applique le mode et le thème choisis', async () => {
    const { fixture, panel } = await open();
    const theme = TestBed.inject(ThemeService);
    [...panel.querySelectorAll<HTMLElement>('[role="group"] [role="button"], [role="group"] button')].find((button) => button.textContent?.includes('Système'))!.click();
    themes(panel).find((button) => button.textContent?.includes('Forest'))!.click();
    await fixture.whenStable();
    expect(theme.mode()).toBe('system');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('system');
    expect([theme.primary(), theme.surface()]).toEqual(['emerald', 'zinc']);
  });

  it('montre en tête le thème en cours s’il n’est pas dans le menu, ou « Personnalisé »', async () => {
    const theme = TestBed.inject(ThemeService);
    theme.applyTheme(UI_THEMES.find((item) => item.id === 'azure')!);
    const { fixture, panel } = await open();
    expect(names(panel)[0]).toBe('Azure');
    theme.setSurface('stone');
    await fixture.whenStable();
    expect(names(panel)[0]).toBe('Personnalisé');
    expect(names(panel)).toHaveLength(DEFAULT_MENU_THEMES.length + 1);
  });

  it('propose sous un thème d’éditeur ses accents, sans leur nom écrit', async () => {
    const theme = TestBed.inject(ThemeService);
    theme.selectTheme('catppuccin');
    const { fixture, panel } = await open();
    const accents = [...panel.querySelectorAll<HTMLButtonElement>('button.accent')];
    expect(accents.map((button) => button.getAttribute('aria-label'))).toEqual(['Mauve', 'Peach', 'Sky', 'Red', 'Green']);
    expect(accents.every((button) => button.textContent?.trim() === '')).toBe(true);
    accents[2]!.click();
    await fixture.whenStable();
    expect(theme.editorAccent()).toBe('sky');
    expect(await axeViolations(panel)).toEqual([]);
  });
});
