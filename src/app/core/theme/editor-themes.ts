import type { EditorTheme } from '../../interfaces/editor-theme';
import type { EditorThemeVariant } from '../../interfaces/editor-theme-variant';
import type { PaletteShade } from '../../interfaces/palette-shade';
import { contrastRatio, fromOklch, mixHex, toOklch } from './color-math';
import { SHADES, paletteColor } from './palettes';

/**
 * Thèmes « inspirés des éditeurs » (maquette des thèmes, 18 et 19/12/2026) : fond, texte, accent et
 * palette des graphiques repris des palettes publiées, vérifiées le 18/12/2026 :
 * Ayu `ayu-theme/ayu-colors`, Catppuccin `catppuccin/palette` (Mocha / Latte), Dracula
 * spec.draculatheme.com, Everforest `sainnhe/everforest`, Gruvbox `morhetz/gruvbox` (bright / faded),
 * Monokai `microsoft/vscode` (theme-monokai), Night Owl `sdras/night-owl-vscode-theme`, Nord nordtheme.com,
 * One Dark / One Light `atom/atom`, Rosé Pine `rose-pine/neovim` (main / dawn), Solarized
 * ethanschoonover.com, Tokyo Night `folke/tokyonight.nvim` (night / day). Terminal : palette maison.
 * Accents au choix d'Ayu, Catppuccin, Everforest et Monokai : valeurs données par l'utilisateur (19/12/2026).
 * Chaque palette a au moins 7 couleurs (jours de la semaine) ; une même place garde la même famille de
 * couleur en clair et en sombre.
 */
export const EDITOR_THEMES: readonly EditorTheme[] = [
  {
    id: 'ayu', name: 'Ayu', defaultAccent: 'yellow',
    accents: [
      { id: 'red', name: 'Red', dark: '#f07178', light: '#f07171' },
      { id: 'orange', name: 'Orange', dark: '#ff8f40', light: '#fa8532' },
      { id: 'yellow', name: 'Yellow', dark: '#ffb454', light: '#eba400' },
      { id: 'green', name: 'Green', dark: '#aad94c', light: '#86b300' },
      { id: 'blue', name: 'Blue', dark: '#95e6cb', light: '#4cbf99' },
      { id: 'sky', name: 'Sky', dark: '#59c2ff', light: '#22a4e6' },
      { id: 'purple', name: 'Purple', dark: '#d2a6ff', light: '#a37acc' },
    ],
    dark: { background: '#10141c', text: '#bfbdb6', accent: '#e6b450', chart: ['#f07178', '#59c2ff', '#ff8f40', '#d2a6ff', '#aad94c', '#f29668', '#95e6cb', '#ffb454', '#39bae6', '#e6c08a'] },
    light: { background: '#fcfcfc', text: '#5c6166', accent: '#f29718', chart: ['#f07171', '#22a4e6', '#fa8532', '#a37acc', '#86b300', '#f2a191', '#4cbf99', '#eba400', '#55b4d4', '#e59645'] },
  },
  {
    id: 'catppuccin', name: 'Catppuccin', defaultAccent: 'mauve',
    accents: [
      { id: 'mauve', name: 'Mauve', dark: '#cba6f7', light: '#8839ef' },
      { id: 'peach', name: 'Peach', dark: '#fab387', light: '#fe640b' },
      { id: 'sky', name: 'Sky', dark: '#89dceb', light: '#04a5e5' },
      { id: 'red', name: 'Red', dark: '#f38ba8', light: '#d20f39' },
      { id: 'green', name: 'Green', dark: '#a6e3a1', light: '#40a02b' },
    ],
    dark: { background: '#1e1e2e', text: '#cdd6f4', accent: '#cba6f7', chart: ['#cba6f7', '#fab387', '#94e2d5', '#f5c2e7', '#a6e3a1', '#89b4fa', '#f9e2af', '#f38ba8', '#89dceb', '#f2cdcd', '#b4befe', '#eba0ac', '#74c7ec', '#f5e0dc'] },
    light: { background: '#eff1f5', text: '#4c4f69', accent: '#8839ef', chart: ['#8839ef', '#fe640b', '#179299', '#ea76cb', '#40a02b', '#1e66f5', '#df8e1d', '#d20f39', '#04a5e5', '#dd7878', '#7287fd', '#e64553', '#209fb5', '#dc8a78'] },
  },
  {
    id: 'dracula', name: 'Dracula',
    dark: { background: '#282a36', text: '#f8f8f2', accent: '#bd93f9', chart: ['#bd93f9', '#50fa7b', '#ff79c6', '#8be9fd', '#ffb86c', '#ff5555', '#f1fa8c'] },
    light: null,
  },
  {
    id: 'everforest', name: 'Everforest', defaultAccent: 'green',
    accents: [
      { id: 'red', name: 'Red', dark: '#e67e80', light: '#f85552' },
      { id: 'orange', name: 'Orange', dark: '#e69875', light: '#f57d26' },
      { id: 'yellow', name: 'Yellow', dark: '#dbbc7f', light: '#dfa000' },
      { id: 'green', name: 'Green', dark: '#a7c080', light: '#8da101' },
      { id: 'blue', name: 'Blue', dark: '#7fbbb3', light: '#3a94c5' },
      { id: 'aqua', name: 'Aqua', dark: '#83c092', light: '#35a77c' },
      { id: 'purple', name: 'Purple', dark: '#d699b6', light: '#df69ba' },
    ],
    dark: { background: '#2d353b', text: '#d3c6aa', accent: '#a7c080', chart: ['#a7c080', '#d699b6', '#7fbbb3', '#e69875', '#83c092', '#e67e80', '#dbbc7f'] },
    light: { background: '#fdf6e3', text: '#5c6a72', accent: '#8da101', chart: ['#8da101', '#df69ba', '#3a94c5', '#f57d26', '#35a77c', '#f85552', '#dfa000'] },
  },
  {
    id: 'gruvbox', name: 'Gruvbox',
    dark: { background: '#282828', text: '#ebdbb2', accent: '#fe8019', chart: ['#fe8019', '#83a598', '#fabd2f', '#d3869b', '#b8bb26', '#fb4934', '#8ec07c'] },
    light: { background: '#fbf1c7', text: '#3c3836', accent: '#af3a03', chart: ['#af3a03', '#076678', '#b57614', '#8f3f71', '#79740e', '#9d0006', '#427b58'] },
  },
  {
    id: 'monokai', name: 'Monokai', defaultAccent: 'green',
    accents: [
      { id: 'red', name: 'Red', dark: '#ff6188', light: '#e14775' },
      { id: 'orange', name: 'Orange', dark: '#fc9867', light: '#e16032' },
      { id: 'yellow', name: 'Yellow', dark: '#ffd866', light: '#cc7a0a' },
      { id: 'green', name: 'Green', dark: '#a9dc76', light: '#269d69' },
      { id: 'blue', name: 'Blue', dark: '#78dce8', light: '#1c8ca8' },
      { id: 'purple', name: 'Purple', dark: '#ab9df2', light: '#7058be' },
    ],
    dark: { background: '#272822', text: '#f8f8f2', accent: '#a6e22e', chart: ['#a6e22e', '#f92672', '#66d9ef', '#fd971f', '#ae81ff', '#e6db74', '#6796e6'] },
    light: null,
  },
  {
    id: 'nightowl', name: 'Night Owl',
    dark: { background: '#011627', text: '#d6deeb', accent: '#82aaff', chart: ['#82aaff', '#f78c6c', '#7fdbca', '#c792ea', '#c5e478', '#ff5874', '#ecc48d', '#ffcb8b'] },
    light: { background: '#fbfbfb', text: '#403f53', accent: '#4876d6', chart: ['#4876d6', '#bc5454', '#0c969b', '#994cc3', '#8bd649', '#aa0982', '#e0af02'] },
  },
  {
    id: 'nord', name: 'Nord',
    dark: { background: '#2e3440', text: '#eceff4', accent: '#88c0d0', chart: ['#88c0d0', '#d08770', '#a3be8c', '#b48ead', '#ebcb8b', '#5e81ac', '#bf616a', '#8fbcbb', '#81a1c1'] },
    light: null,
  },
  {
    id: 'one', name: 'One Dark',
    dark: { background: '#282c34', text: '#abb2bf', accent: '#61afef', chart: ['#61afef', '#d19a66', '#98c379', '#c678dd', '#56b6c2', '#e06c75', '#e5c07b', '#be5046'] },
    light: { background: '#fafafa', text: '#383a42', accent: '#4078f2', chart: ['#4078f2', '#b76b01', '#50a14f', '#a626a4', '#0184bc', '#e45649', '#cb7701', '#ca1243'] },
  },
  {
    id: 'rosepine', name: 'Rosé Pine',
    dark: { background: '#191724', text: '#e0def4', accent: '#c4a7e7', chart: ['#c4a7e7', '#f6c177', '#9ccfd8', '#eb6f92', '#95b1ac', '#ebbcba', '#31748f'] },
    light: { background: '#faf4ed', text: '#464261', accent: '#907aa9', chart: ['#907aa9', '#ea9d34', '#56949f', '#b4637a', '#6d8f89', '#d7827e', '#286983'] },
  },
  {
    id: 'solarized', name: 'Solarized',
    dark: { background: '#002b36', text: '#839496', accent: '#268bd2', chart: ['#268bd2', '#cb4b16', '#859900', '#d33682', '#2aa198', '#b58900', '#6c71c4', '#dc322f'] },
    light: { background: '#fdf6e3', text: '#657b83', accent: '#268bd2', chart: ['#268bd2', '#cb4b16', '#859900', '#d33682', '#2aa198', '#b58900', '#6c71c4', '#dc322f'] },
  },
  {
    id: 'tokyonight', name: 'Tokyo Night',
    dark: { background: '#1a1b26', text: '#c0caf5', accent: '#7aa2f7', chart: ['#7aa2f7', '#ff9e64', '#9ece6a', '#bb9af7', '#7dcfff', '#f7768e', '#e0af68', '#1abc9c', '#9d7cd8'] },
    light: { background: '#e1e2e7', text: '#3760bf', accent: '#2e7de9', chart: ['#2e7de9', '#b15c00', '#587539', '#9854f1', '#007197', '#f52a65', '#8c6c3e', '#118c74', '#7847bd'] },
  },
  {
    id: 'terminal', name: 'Terminal',
    dark: { background: '#0a0f0b', text: '#c8f7c5', accent: '#00e65b', chart: ['#00e65b', '#ffb000', '#33ccff', '#ff5fd2', '#ff5f5f', '#c8c8c8', '#5f87ff'] },
    light: null,
  },
];

export function findEditorTheme(id: string | null | undefined): EditorTheme | null {
  return EDITOR_THEMES.find((theme) => theme.id === id) ?? null;
}

/** Accent choisi d'un thème : celui demandé s'il existe, sinon celui par défaut, sinon le premier ; `null` sans accents au choix. */
export function editorAccentId(theme: EditorTheme, requested: string | null | undefined): string | null {
  const accents = theme.accents ?? [];
  if (!accents.length) return null;
  return (accents.find((accent) => accent.id === requested) ?? accents.find((accent) => accent.id === theme.defaultAccent) ?? accents[0]!).id;
}

/**
 * Variante appliquée dans un mode : la claire officielle en clair, sinon la sombre (nuances claires
 * calculées à partir d'elle).
 */
export function editorVariant(theme: EditorTheme, dark: boolean): EditorThemeVariant {
  return dark || !theme.light ? theme.dark : theme.light;
}

/** Couleur d'accentuation d'un thème dans un mode (accent choisi s'il en propose plusieurs). */
export function editorAccentColor(theme: EditorTheme, accentId: string | null | undefined, dark: boolean): string {
  const id = editorAccentId(theme, accentId);
  const accent = theme.accents?.find((candidate) => candidate.id === id);
  if (accent) return dark ? accent.dark : accent.light;
  return editorVariant(theme, dark).accent;
}

type Scale = Record<PaletteShade, string>;
const toScale = (values: readonly string[]) => Object.fromEntries(SHADES.map((shade, index) => [shade, values[index]!])) as Scale;
const oklchOf = (name: 'violet' | 'slate') => SHADES.map((shade) => toOklch(paletteColor(name, shade)));

/**
 * Gamme de onze nuances autour d'une couleur, placée en `index` (4 = nuance 400, la couleur primaire
 * du mode sombre ; 5 = 500, celle du mode clair) : la clarté et la saturation suivent celles du violet
 * d'Aura, la teinte reste celle de la couleur.
 */
export function anchoredScale(hex: string, index: number): Scale {
  const violet = oklchOf('violet');
  const [lightness, chroma, hue] = toOklch(hex);
  return toScale(
    violet.map(([violetLightness, violetChroma], i) => {
      if (i === index) return hex;
      const l = i < index ? Math.max(violetLightness, lightness + 0.04 * (index - i)) : Math.min(violetLightness, lightness - 0.08 * (i - index));
      return fromOklch([Math.min(l, 0.98), Math.min(chroma * (violetChroma / violet[index]![1]), 0.3), hue]);
    }),
  );
}

/**
 * Surface sombre ancrée sur le fond de l'éditeur (nuance 900, celle des cartes) : nuances voisines
 * calculées, la 400 (texte atténué) éclaircie jusqu'à 4,5:1 sur le fond.
 */
export function darkSurfaceScale(background: string): Scale {
  const [bgLightness, bgChroma, bgHue] = toOklch(background);
  const l = oklchOf('slate').map(([lightness]) => lightness);
  l[9] = bgLightness;
  l[10] = Math.max(0.08, bgLightness - 0.05);
  l[8] = bgLightness + 0.07;
  l[7] = bgLightness + 0.14;
  l[6] = Math.max(l[6]!, bgLightness + 0.22);
  for (let i = 8; i >= 0; i--) l[i] = Math.max(l[i]!, l[i + 1]! + 0.03);
  const chroma = Math.min(bgChroma, 0.06);
  const surface = l.map((lightness, i) => (i === 9 ? background : fromOklch([Math.min(lightness, 0.99), i < 4 ? chroma * 0.35 : chroma, bgHue])));
  let muted = l[4]!;
  while (contrastRatio(surface[4]!, surface[9]!) < 4.5 && muted < 0.95) {
    muted += 0.02;
    surface[4] = fromOklch([muted, chroma, bgHue]);
  }
  return toScale(surface);
}

/** Surface claire teintée par le fond de l'éditeur : clarté de slate, teinte du fond. */
export function lightSurfaceScale(background: string): Scale {
  const [, bgChroma, bgHue] = toOklch(background);
  const chroma = Math.min(Math.max(bgChroma * 3, 0.012), 0.045);
  return toScale(oklchOf('slate').map(([lightness], i) => fromOklch([lightness, i < 3 ? chroma * 0.6 : chroma, bgHue])));
}

/**
 * Gamme de l'accent d'un thème dans un mode, posée sur la nuance que le mode emploie pour la couleur
 * primaire (400 en sombre, 500 en clair). Sans variante claire ni accent clair, le mode clair reprend la
 * gamme du mode sombre.
 */
export function editorPrimaryScale(theme: EditorTheme, accentId: string | null | undefined, dark: boolean): Scale {
  if (!dark && !theme.light && !theme.accents) return anchoredScale(editorAccentColor(theme, accentId, true), 4);
  return anchoredScale(editorAccentColor(theme, accentId, dark), dark ? 4 : 5);
}

/**
 * Surfaces d'un thème, pour les deux modes, selon l'usage d'Aura (fond de page 950 / 50, cartes 900 / 0,
 * texte 0 / 700) :
 * - sombre : le fond de l'éditeur sur les cartes, son texte en nuance 0 ;
 * - clair, variante officielle : son fond sur la page, les cartes un peu plus claires, son texte en 700 ;
 * - clair sans variante officielle : les nuances claires de la surface sombre, cartes blanches.
 */
export function editorSurfaceScales(theme: EditorTheme): { light: Record<'0' | PaletteShade, string>; dark: Record<'0' | PaletteShade, string> } {
  const dark = { 0: theme.dark.text, ...darkSurfaceScale(theme.dark.background) };
  if (!theme.light) return { light: { 0: '#ffffff', ...darkSurfaceScale(theme.dark.background) }, dark };
  const { background, text } = theme.light;
  return { light: { ...lightSurfaceScale(background), 0: mixHex(background, '#ffffff', 0.6), 50: background, 700: text }, dark };
}
