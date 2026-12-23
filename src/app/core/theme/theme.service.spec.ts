import { TestBed } from '@angular/core/testing';
import { PRIMARY_STORAGE_KEY, SURFACE_STORAGE_KEY, paletteColor } from './palettes';
import { EDITOR_ACCENTS_STORAGE_KEY, EDITOR_THEME_STORAGE_KEY, readStoredSelection } from './theme-scales';
import { stubPhone } from '../../../testing/test-helpers';
import { THEME_STORAGE_KEY, ThemeService } from './theme.service';
import { CUSTOM_THEMES_STORAGE_KEY, DEFAULT_MENU_THEMES, MENU_THEMES_STORAGE_KEY, UI_THEMES } from './ui-themes';

describe('ThemeService', () => {
  const html = document.documentElement;

  beforeEach(() => {
    localStorage.clear();
    html.classList.remove('app-dark');
    TestBed.resetTestingModule();
  });

  afterEach(() => vi.restoreAllMocks());

  it('applique le thème sombre par défaut', () => {
    const theme = TestBed.inject(ThemeService);
    TestBed.tick();
    expect(theme.mode()).toBe('dark');
    expect(html.classList.contains('app-dark')).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('bascule vers le thème clair, le mémorise, et le retrouve au chargement suivant', () => {
    const theme = TestBed.inject(ThemeService);
    theme.toggle();
    TestBed.tick();
    expect(html.classList.contains('app-dark')).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

    TestBed.resetTestingModule();
    expect(TestBed.inject(ThemeService).mode()).toBe('light');
  });

  it('démarre en violet et slate, puis mémorise et retrouve la couleur et la surface choisies', () => {
    const theme = TestBed.inject(ThemeService);
    expect(theme.primary()).toBe('violet');
    expect(theme.surface()).toBe('slate');
    theme.primary.set('emerald');
    theme.surface.set('stone');
    TestBed.tick();
    expect(localStorage.getItem(PRIMARY_STORAGE_KEY)).toBe('emerald');
    expect(localStorage.getItem(SURFACE_STORAGE_KEY)).toBe('stone');

    TestBed.resetTestingModule();
    const next = TestBed.inject(ThemeService);
    expect(next.primary()).toBe('emerald');
    expect(next.surface()).toBe('stone');
    expect(readStoredSelection(localStorage)).toEqual({ primary: 'emerald', surface: 'stone', editor: null, accent: null });
  });

  it('ignore une palette inconnue et retombe sur violet et slate', () => {
    localStorage.setItem(PRIMARY_STORAGE_KEY, 'or');
    localStorage.setItem(SURFACE_STORAGE_KEY, '<script>');
    const theme = TestBed.inject(ThemeService);
    expect(theme.primary()).toBe('violet');
    expect(theme.surface()).toBe('slate');
    expect(readStoredSelection(null)).toEqual({ primary: 'violet', surface: 'slate', editor: null, accent: null });
  });

  it('colore les graphiques avec la palette attitrée à l’accent : films, puis séries, puis groupes', () => {
    const theme = TestBed.inject(ThemeService);
    // Sombre et violet par défaut : violet 400, puis citron vert, rouge, cyan… (teintes les plus éloignées).
    const colors = theme.chartColors();
    expect([colors.Movie, colors.Episode, colors.line]).toEqual(['#a78bfa', '#a3e635', '#e2e8f0']);
    expect(colors.groups(7)).toEqual(['#a78bfa', '#a3e635', '#f87171', '#22d3ee', '#facc15', '#60a5fa', '#2dd4bf']);
    // Les deux premières couleurs d'un graphique à 3 groupes sont celles des films et des séries.
    expect(colors.groups(3).slice(0, 2)).toEqual([colors.Movie, colors.Episode]);
    // Au-delà de la palette, gris.
    expect(colors.groups(8)[7]).toBe('#7c8aa0');
    theme.toggle();
    expect([theme.chartColors().Movie, theme.chartColors().line]).toEqual(['#7c3aed', '#334155']);
    // Accent émeraude : la palette change avec l'accent (séries en rose).
    theme.setPrimary('emerald');
    expect([theme.chartColors().Movie, theme.chartColors().Episode]).toEqual(['#059669', '#db2777']);
  });

  it('propose un dégradé de l’accent, réparti selon le nombre de groupes, et le mémorise', () => {
    const theme = TestBed.inject(ThemeService);
    theme.chartColorMode.set('shades');
    TestBed.tick();
    expect(localStorage.getItem('jfs-chart-colors')).toBe('shades');
    const { Movie, Episode, groups } = theme.chartColors();
    expect(groups(1)).toEqual([Movie]);
    expect(groups(2)).toEqual([Movie, Episode]);
    expect(groups(5)).toHaveLength(5);
    expect(new Set(groups(5)).size).toBe(5);
  });

  it('applique un thème d’éditeur, ses couleurs de graphiques et son accent au choix', () => {
    const theme = TestBed.inject(ThemeService);
    theme.selectTheme('dracula');
    TestBed.tick();
    expect([theme.currentId(), theme.uiTheme(), theme.editorAccent()]).toEqual(['dracula', null, null]);
    expect([theme.chartColors().Movie, theme.chartColors().Episode]).toEqual(['#bd93f9', '#50fa7b']);
    expect(localStorage.getItem(EDITOR_THEME_STORAGE_KEY)).toBe('dracula');

    theme.selectTheme('catppuccin');
    expect(theme.editorAccent()).toBe('mauve');
    theme.setEditorAccent('peach');
    theme.setEditorAccent('inconnu');
    TestBed.tick();
    expect(theme.editorAccent()).toBe('peach');
    expect(theme.chartColors().Movie).toBe('#fab387');
    expect(JSON.parse(localStorage.getItem(EDITOR_ACCENTS_STORAGE_KEY)!)).toEqual({ catppuccin: 'peach' });

    TestBed.resetTestingModule();
    const next = TestBed.inject(ThemeService);
    expect([next.currentId(), next.editorAccent()]).toEqual(['catppuccin', 'peach']);
    // Une couleur d'Aura quitte le thème d'éditeur.
    next.setPrimary('teal');
    TestBed.tick();
    expect(next.editorTheme()).toBeNull();
    expect(localStorage.getItem(EDITOR_THEME_STORAGE_KEY)).toBeNull();
  });

  it('fonctionne sans stockage (navigation privée) et ignore une valeur inconnue', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'violet');
    expect(TestBed.inject(ThemeService).mode()).toBe('dark');

    TestBed.resetTestingModule();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('stockage refusé');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('stockage refusé');
    });
    const theme = TestBed.inject(ThemeService);
    theme.toggle();
    expect(() => TestBed.tick()).not.toThrow();
    expect(html.classList.contains('app-dark')).toBe(false);
  });

  it('suit le réglage de l’appareil en mode « Système », en direct', () => {
    const setDark = stubPhone(false);
    localStorage.setItem(THEME_STORAGE_KEY, 'system');
    const theme = TestBed.inject(ThemeService);
    TestBed.tick();
    expect(theme.mode()).toBe('system');
    expect(theme.isDark()).toBe(false);
    expect(html.classList.contains('app-dark')).toBe(false);

    setDark(true);
    TestBed.tick();
    expect(theme.isDark()).toBe(true);
    expect(html.classList.contains('app-dark')).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('system');

    // La bascule des pages de connexion passe à l'inverse de l'affichage en cours.
    theme.toggle();
    expect(theme.mode()).toBe('light');
    vi.unstubAllGlobals();
  });

  it('applique un thème nommé et reconnaît un mélange personnalisé', () => {
    const theme = TestBed.inject(ThemeService);
    expect(theme.uiTheme()?.name).toBe('Twilight');
    theme.applyTheme(UI_THEMES.find((item) => item.id === 'forest')!);
    TestBed.tick();
    expect([theme.primary(), theme.surface(), theme.uiTheme()?.name]).toEqual(['emerald', 'zinc', 'Forest']);
    theme.setSurface('stone');
    expect(theme.uiTheme()).toBeNull();
    expect(theme.currentId()).toBeNull();
  });

  it('mémorise les thèmes du menu, dans l’ordre des thèmes, liste vide comprise', () => {
    const theme = TestBed.inject(ThemeService);
    expect(theme.menuThemes()).toEqual(DEFAULT_MENU_THEMES);
    theme.toggleMenuTheme('azure');
    theme.toggleMenuTheme('twilight');
    TestBed.tick();
    // Ordre de la liste : thèmes de l'application, puis thèmes d'éditeurs.
    const expected = ['forest', 'ocean', 'seafoam', 'desert', 'raspberry', 'azure', 'dracula', 'nord'];
    expect(theme.menuThemes()).toEqual(expected);
    expect(localStorage.getItem(MENU_THEMES_STORAGE_KEY)).toBe(expected.join(','));

    localStorage.setItem(MENU_THEMES_STORAGE_KEY, 'azure,inconnu,nord,forest');
    TestBed.resetTestingModule();
    expect(TestBed.inject(ThemeService).menuThemes()).toEqual(['forest', 'azure', 'nord']);

    localStorage.setItem(MENU_THEMES_STORAGE_KEY, '');
    TestBed.resetTestingModule();
    expect(TestBed.inject(ThemeService).menuThemes()).toEqual([]);
  });

  it('enregistre, renomme et supprime un thème, avec sa place dans le menu', () => {
    const theme = TestBed.inject(ThemeService);
    expect(theme.saveCustomTheme('Déjà pris')).toBeNull(); // couleurs de Twilight
    theme.selectTheme('nord');
    expect(theme.saveCustomTheme('Thème d’éditeur')).toBeNull();
    theme.setPrimary('lime');
    expect(theme.saveCustomTheme('   ')).toBeNull();
    const saved = theme.saveCustomTheme('  Doré  ')!;
    TestBed.tick();
    expect(saved).toEqual(expect.objectContaining({ name: 'Doré', primary: 'lime', surface: 'slate', custom: true }));
    expect(theme.uiTheme()?.id).toBe(saved.id);
    expect(theme.themes().at(-1)?.id).toBe(saved.id);
    expect(theme.menuThemes().at(-1)).toBe(saved.id);
    expect(JSON.parse(localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY)!)).toEqual([{ id: saved.id, name: 'Doré', primary: 'lime', surface: 'slate' }]);

    theme.renameCustomTheme(saved.id, 'Or pâle');
    theme.renameCustomTheme(saved.id, '');
    expect(theme.customThemes()[0]?.name).toBe('Or pâle');

    TestBed.tick();
    TestBed.resetTestingModule();
    const next = TestBed.inject(ThemeService);
    expect(next.uiTheme()?.name).toBe('Or pâle');
    expect(next.menuThemes()).toContain(saved.id);

    next.deleteCustomTheme(saved.id);
    TestBed.tick();
    expect(next.customThemes()).toEqual([]);
    expect(next.menuThemes()).not.toContain(saved.id);
    expect(next.primary()).toBe('lime');
  });

  it('ignore les thèmes enregistrés mal formés', () => {
    localStorage.setItem(
      CUSTOM_THEMES_STORAGE_KEY,
      JSON.stringify([{ id: 'a', name: 'Bon', primary: 'cyan', surface: 'zinc' }, { id: 'b', name: 'Mauvais', primary: 'rouge', surface: 'zinc' }, null, 'x']),
    );
    expect(TestBed.inject(ThemeService).customThemes().map((item) => item.name)).toEqual(['Bon']);
    localStorage.setItem(CUSTOM_THEMES_STORAGE_KEY, '{pas du json');
    TestBed.resetTestingModule();
    expect(TestBed.inject(ThemeService).customThemes()).toEqual([]);
  });

  it('donne sa couleur principale à l’icône de l’onglet : nuance 400 en sombre, 500 en clair, accent d’un thème d’éditeur', () => {
    const theme = TestBed.inject(ThemeService);
    const icon = () => decodeURIComponent(document.head.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]')!.href);
    TestBed.tick();
    expect(theme.primaryColor()).toBe(paletteColor('violet', '400'));
    expect(icon()).toContain(`fill="${paletteColor('violet', '400')}"`);
    theme.toggle();
    TestBed.tick();
    expect(icon()).toContain(`fill="${paletteColor('violet', '500')}"`);
    theme.toggle();
    theme.selectTheme('catppuccin');
    TestBed.tick();
    expect(theme.primaryColor()).toBe('#cba6f7');
    expect(icon()).toContain('fill="#cba6f7"');
  });
});
