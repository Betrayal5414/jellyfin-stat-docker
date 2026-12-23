import { EDITOR_ACCENTS_STORAGE_KEY, EDITOR_THEME_STORAGE_KEY, THEME_STORAGE_KEY, readStartupDark, readStartupScales, readStoredSelection } from './theme-scales';

describe('theme-scales', () => {
  beforeEach(() => localStorage.clear());

  it('renvoie aux palettes d’Aura pour un thème de l’application, les mêmes dans les deux modes', () => {
    const scales = readStartupScales(localStorage, null);
    expect(scales.primary['500']).toBe('{violet.500}');
    expect(scales.surface.light).toEqual(scales.surface.dark);
    expect(scales.surface.dark['0']).toBe('#ffffff');
  });

  it('calcule les gammes d’un thème d’éditeur : son fond sur les cartes, son texte, son accent selon le mode', () => {
    localStorage.setItem(EDITOR_THEME_STORAGE_KEY, 'catppuccin');
    localStorage.setItem(EDITOR_ACCENTS_STORAGE_KEY, JSON.stringify({ catppuccin: 'green' }));
    const dark = readStartupScales(localStorage, null);
    expect(dark.surface.dark['900']).toBe('#1e1e2e');
    expect(dark.surface.dark['0']).toBe('#cdd6f4');
    expect(dark.primary['400']).toBe('#a6e3a1');
    // Clair : la variante Latte, son fond sur la page, son texte en 700, l'accent clair en 500.
    expect(dark.surface.light['50']).toBe('#eff1f5');
    expect(dark.surface.light['700']).toBe('#4c4f69');
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    expect(readStartupScales(localStorage, null).primary['500']).toBe('#40a02b');
  });

  it('ignore un thème d’éditeur inconnu et lit le mode « Système » sur l’appareil', () => {
    localStorage.setItem(EDITOR_THEME_STORAGE_KEY, 'inconnu');
    expect(readStoredSelection(localStorage).editor).toBeNull();
    localStorage.setItem(THEME_STORAGE_KEY, 'system');
    const view = { matchMedia: () => ({ matches: false }) as unknown as MediaQueryList };
    expect(readStartupDark(localStorage, view)).toBe(false);
    expect(readStartupDark(null, null)).toBe(true);
  });
});
