import { contrastRatio } from './color-math';
import { EDITOR_THEMES, editorAccentColor, editorAccentId, editorSurfaceScales } from './editor-themes';

describe('thèmes d’éditeurs', () => {
  it('ont tous au moins 7 couleurs de graphiques, dans les deux variantes', () => {
    for (const theme of EDITOR_THEMES) {
      expect(theme.dark.chart.length, theme.name).toBeGreaterThanOrEqual(7);
      if (theme.light) expect(theme.light.chart.length, theme.name).toBeGreaterThanOrEqual(7);
    }
  });

  it('gardent un texte atténué lisible (4,5:1) sur leurs cartes en sombre, et leur fond sur les cartes', () => {
    for (const theme of EDITOR_THEMES) {
      const { dark } = editorSurfaceScales(theme);
      expect(dark['900'], theme.name).toBe(theme.dark.background);
      expect(contrastRatio(dark['400'], dark['900']), theme.name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('choisissent l’accent demandé, sinon celui par défaut', () => {
    const ayu = EDITOR_THEMES.find((theme) => theme.id === 'ayu')!;
    expect(editorAccentId(ayu, 'sky')).toBe('sky');
    expect(editorAccentId(ayu, 'inconnu')).toBe('yellow');
    expect(editorAccentColor(ayu, 'sky', true)).toBe('#59c2ff');
    expect(editorAccentColor(ayu, 'sky', false)).toBe('#22a4e6');
    const nord = EDITOR_THEMES.find((theme) => theme.id === 'nord')!;
    expect(editorAccentId(nord, 'sky')).toBeNull();
    expect(editorAccentColor(nord, null, false)).toBe('#88c0d0');
  });
});
