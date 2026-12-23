import { DOCUMENT } from '@angular/common';
import { Service, computed, effect, inject, signal } from '@angular/core';
import { updatePrimaryPalette, updateSurfacePalette } from '@openng/optimus-ui-themes';
import type { ChartColorMode } from '../../interfaces/chart-color-mode';
import type { ChartColors } from '../../interfaces/chart-colors';
import type { ChartShape } from '../../interfaces/chart-shape';
import type { EditorTheme } from '../../interfaces/editor-theme';
import type { PrimaryPalette } from '../../interfaces/primary-palette';
import type { ShareMeasure } from '../../interfaces/share-measure';
import type { ShareStyle } from '../../interfaces/share-style';
import type { SurfacePalette } from '../../interfaces/surface-palette';
import type { ThemeEntry } from '../../interfaces/theme-entry';
import type { ThemeLook } from '../../interfaces/theme-look';
import type { ThemeMode } from '../../interfaces/theme-mode';
import type { UiTheme } from '../../interfaces/ui-theme';
import { storedSignal } from '../storage/stored-signal';
import {
  CHART_COLOR_MODES,
  CHART_COLOR_MODE_STORAGE_KEY,
  DEFAULT_CHART_COLOR_MODE,
  UNKNOWN_GREY,
  accentFirst,
  accentPalette,
  chartShade,
  shadeRamp,
} from './chart-palettes';
import { CHART_SHAPES, CHART_SHAPE_STORAGE_KEY, DEFAULT_CHART_SHAPE } from './chart-shapes';
import { readableOn } from './color-math';
import { applyFavicon } from './favicon';
import { EDITOR_THEMES, editorAccentColor, editorAccentId, editorPrimaryScale, editorSurfaceScales, editorVariant, findEditorTheme } from './editor-themes';
import { PRIMARY_STORAGE_KEY, SURFACE_STORAGE_KEY, paletteColor } from './palettes';
import { DARK_MODE_CLASS } from './preset';
import { DEFAULT_SHARE_MEASURE, DEFAULT_SHARE_STYLE, SHARE_MEASURES, SHARE_MEASURE_STORAGE_KEY, SHARE_STYLES, SHARE_STYLE_STORAGE_KEY } from './share-styles';
import { EDITOR_ACCENTS_STORAGE_KEY, EDITOR_THEME_STORAGE_KEY, THEME_STORAGE_KEY, readStoredEditorAccents, readStoredSelection, themeScales } from './theme-scales';
import {
  CUSTOM_THEMES_STORAGE_KEY,
  MENU_THEMES_STORAGE_KEY,
  THEME_NAME_MAX_LENGTH,
  UI_THEMES,
  findUiTheme,
  readStoredCustomThemes,
  readStoredMenuThemes,
} from './ui-themes';

export { THEME_STORAGE_KEY } from './theme-scales';

/**
 * Thème de l'interface, mémorisé dans le navigateur :
 * - mode clair, sombre (par défaut) ou « Système » (celui de l'appareil, suivi en direct) ;
 * - thème : couleur d'accentuation et surface d'Aura (un thème de l'application, un thème enregistré ou
 *   un mélange personnalisé), ou thème inspiré d'un éditeur (ses couleurs, avec l'accent choisi parmi
 *   les siens) ; thèmes proposés dans le menu de la barre haute ;
 * - couleurs des graphiques : palette du thème (par défaut) ou dégradé de l'accent ;
 * - forme des graphiques d'évolution, présentation et mesure des répartitions.
 *
 * Le preset est construit au démarrage avec le thème mémorisé (app.config.ts) ; un nouveau choix change
 * ses gammes aussitôt, sans recharger la page. Le stockage peut être indisponible (navigation privée,
 * réglages) : le thème fonctionne alors sans être mémorisé.
 */
@Service()
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly storage = safeStorage(this.document.defaultView);
  private readonly stored = readStoredSelection(this.storage);

  readonly mode = signal<ThemeMode>(readStoredMode(this.storage));
  /** L'appareil demande un affichage sombre (suivi en direct, pour le mode « Système »). */
  private readonly systemDark = signal(false);
  /** Affichage sombre en ce moment : mode sombre, ou mode « Système » sur un appareil réglé en sombre. */
  readonly isDark = computed(() => this.mode() === 'dark' || (this.mode() === 'system' && this.systemDark()));
  readonly primary = signal<PrimaryPalette>(this.stored.primary);
  readonly surface = signal<SurfacePalette>(this.stored.surface);

  /** Thème d'éditeur choisi (identifiant), ou `null` : couleur et surface d'Aura. */
  readonly editorThemeId = signal<string | null>(this.stored.editor?.id ?? null);
  readonly editorTheme = computed<EditorTheme | null>(() => findEditorTheme(this.editorThemeId()));
  /** Accent choisi pour chaque thème d'éditeur qui en propose plusieurs. */
  readonly editorAccents = signal<Readonly<Record<string, string>>>(readStoredEditorAccents(this.storage));
  /** Accent du thème d'éditeur en cours (`null` s'il n'en propose pas plusieurs). */
  readonly editorAccent = computed(() => {
    const editor = this.editorTheme();
    return editor ? editorAccentId(editor, this.editorAccents()[editor.id]) : null;
  });

  /** Thèmes enregistrés par l'utilisateur (Paramètres → Apparence), mémorisés dans ce navigateur. */
  readonly customThemes = signal<readonly UiTheme[]>(readStoredCustomThemes(this.storage));
  /** Thèmes d'Aura : ceux de l'application, puis ceux enregistrés. */
  readonly themes = computed<readonly UiTheme[]>(() => [...UI_THEMES, ...this.customThemes()]);
  /** Thème nommé d'Aura en cours ; `null` pour un thème d'éditeur ou un mélange personnalisé. */
  readonly uiTheme = computed(() => (this.editorTheme() ? null : findUiTheme(this.themes(), this.primary(), this.surface())));
  /** Identifiant du thème en cours (application, éditeur ou enregistré) ; `null` : « Personnalisé ». */
  readonly currentId = computed(() => this.editorTheme()?.id ?? this.uiTheme()?.id ?? null);
  /** Toute la liste : thèmes de l'application, thèmes d'éditeurs, puis thèmes enregistrés. */
  readonly entries = computed<readonly ThemeEntry[]>(() => [
    ...UI_THEMES.map(({ id, name }) => ({ id, name, kind: 'app' as const })),
    ...EDITOR_THEMES.map(({ id, name }) => ({ id, name, kind: 'editor' as const })),
    ...this.customThemes().map(({ id, name }) => ({ id, name, kind: 'custom' as const })),
  ]);
  /** Thèmes proposés dans le menu de la barre haute (identifiants, dans l'ordre de `entries`). */
  readonly menuThemes = signal<readonly string[]>(readStoredMenuThemes(this.storage, this.entries().map((entry) => entry.id)));

  /** Couleurs des graphiques : palette du thème (par défaut) ou dégradé de l'accent. */
  readonly chartColorMode = storedSignal<ChartColorMode>(CHART_COLOR_MODE_STORAGE_KEY, CHART_COLOR_MODES.map((mode) => mode.id), DEFAULT_CHART_COLOR_MODE);
  /** Forme des graphiques d'évolution (Paramètres → Apparence), mémorisée. */
  readonly chartShape = storedSignal<ChartShape>(CHART_SHAPE_STORAGE_KEY, CHART_SHAPES.map((shape) => shape.id), DEFAULT_CHART_SHAPE);
  /** Présentation des répartitions (barre empilée par défaut). */
  readonly shareStyle = storedSignal<ShareStyle>(SHARE_STYLE_STORAGE_KEY, SHARE_STYLES.map((style) => style.id), DEFAULT_SHARE_STYLE);
  /** Mesure des répartitions, pour toute l'application : part du temps (par défaut) ou du nombre. */
  readonly shareMeasure = storedSignal<ShareMeasure>(SHARE_MEASURE_STORAGE_KEY, SHARE_MEASURES, DEFAULT_SHARE_MEASURE);

  /** Gammes du preset pour le thème et le mode en cours. */
  private readonly scales = computed(() =>
    themeScales({ primary: this.primary(), surface: this.surface(), editor: this.editorTheme(), accent: this.editorAccent() }, this.isDark()),
  );

  /** Couleur principale du mode (`--p-primary-color` d'Optimus : nuance 400 en sombre, 500 en clair), en hexadécimal. */
  readonly primaryColor = computed(() => {
    const shade = this.isDark() ? '400' : '500';
    return this.editorTheme() ? this.scales().primary[shade] : paletteColor(this.primary(), shade);
  });

  /** Fond des cartes (couleur hexadécimale) : sert à rendre les couleurs des graphiques lisibles (3:1). */
  private readonly cardColor = computed(() => {
    const dark = this.isDark();
    if (!this.editorTheme()) return dark ? paletteColor(this.surface(), '900') : '#ffffff';
    const surface = this.scales().surface;
    return dark ? surface.dark['900'] : surface.light['0'];
  });

  /**
   * Couleurs des graphiques :
   * - palette du thème : thème de l'application, l'accent puis les teintes d'Aura les plus éloignées ;
   *   thème d'éditeur, sa palette réordonnée à partir de l'accent choisi. Films dans la 1ʳᵉ couleur,
   *   séries dans la 2ᵉ, groupes dans l'ordre ; une couleur sous 3:1 sur le fond des cartes est foncée
   *   (clair) ou éclaircie (sombre) ;
   * - dégradé : nuances de l'accent, réparties selon le nombre de groupes ;
   * - courbe du temps total : la couleur du texte.
   */
  readonly chartColors = computed<ChartColors>(() => {
    const dark = this.isDark();
    const editor = this.editorTheme();
    const card = this.cardColor();
    const scales = this.scales();
    const accent = readableOn(editor ? scales.primary[dark ? '400' : '500'] : chartShade(this.primary(), dark), card, dark);
    const line = editor ? (dark ? scales.surface.dark['0'] : scales.surface.light['700']) : paletteColor(this.surface(), dark ? '200' : '700');
    const grey = UNKNOWN_GREY[dark ? 'dark' : 'light'];
    if (this.chartColorMode() === 'shades') {
      const ramp = (count: number) => shadeRamp(accent, dark, Math.max(count, 1));
      return { Movie: accent, Episode: ramp(2)[1]!, line, groups: (count) => ramp(count).slice(0, count) };
    }
    const base = editor ? accentFirst(editorVariant(editor, dark).chart, accent) : accentPalette(this.primary(), dark);
    const palette = base.map((color, index) => (index === 0 ? accent : readableOn(color, card, dark)));
    return { Movie: palette[0]!, Episode: palette[1]!, line, groups: (count) => Array.from({ length: count }, (_, index) => palette[index] ?? grey) };
  });

  private readonly looks = new Map<string, ThemeLook>();

  /** Couleurs de la vignette « Aa » d'un thème : son fond, « Aa » dans son accent (liseré en clair). */
  look(id: string, dark: boolean): ThemeLook {
    const editor = findEditorTheme(id);
    const key = `${id}|${dark}|${editor ? editorAccentId(editor, this.editorAccents()[id]) : ''}`;
    const known = this.looks.get(key);
    if (known) return known;
    let look: ThemeLook;
    if (editor) {
      const accentId = this.editorAccents()[id];
      const surface = editorSurfaceScales(editor);
      look = dark
        ? { tile: editor.dark.background, accent: editorAccentColor(editor, accentId, true), border: null }
        : { tile: editor.light?.background ?? '#ffffff', accent: editorPrimaryScale(editor, accentId, false)['500'], border: surface.light['400'] };
    } else {
      const theme = this.themes().find((item) => item.id === id) ?? { primary: this.primary(), surface: this.surface() };
      look = dark
        ? { tile: paletteColor(theme.surface, '900'), accent: paletteColor(theme.primary, '400'), border: null }
        : { tile: '#ffffff', accent: paletteColor(theme.primary, '500'), border: paletteColor(theme.surface, '400') };
    }
    this.looks.set(key, look);
    return look;
  }

  /** Gammes du preset en cours : rien à appliquer tant qu'elles n'ont pas changé. */
  private appliedPrimary = JSON.stringify(this.scales().primary);
  private appliedSurface = JSON.stringify(this.scales().surface);

  constructor() {
    const query = this.document.defaultView?.matchMedia?.('(prefers-color-scheme: dark)');
    if (query) {
      this.systemDark.set(query.matches);
      query.addEventListener?.('change', (event) => this.systemDark.set(event.matches));
    }
    effect(() => this.document.documentElement.classList.toggle(DARK_MODE_CLASS, this.isDark()));
    effect(() => this.store(THEME_STORAGE_KEY, this.mode()));
    effect(() => this.store(MENU_THEMES_STORAGE_KEY, this.menuThemes().join(',')));
    effect(() => {
      const { primary, surface } = this.scales();
      const primaryKey = JSON.stringify(primary);
      if (primaryKey !== this.appliedPrimary) {
        updatePrimaryPalette(primary);
        this.appliedPrimary = primaryKey;
      }
      const surfaceKey = JSON.stringify(surface);
      if (surfaceKey !== this.appliedSurface) {
        // Optimus accepte une gamme par mode ({ light, dark }), mais son type n'annonce qu'une gamme.
        updateSurfacePalette(surface as unknown as Parameters<typeof updateSurfacePalette>[0]);
        this.appliedSurface = surfaceKey;
      }
    });
    // Icône de l'onglet : le logo dans la couleur principale.
    effect(() => applyFavicon(this.document, this.primaryColor()));
    effect(() => this.store(PRIMARY_STORAGE_KEY, this.primary()));
    effect(() => this.store(SURFACE_STORAGE_KEY, this.surface()));
    effect(() => {
      const id = this.editorThemeId();
      if (id) this.store(EDITOR_THEME_STORAGE_KEY, id);
      else this.remove(EDITOR_THEME_STORAGE_KEY);
    });
    effect(() => this.store(EDITOR_ACCENTS_STORAGE_KEY, JSON.stringify(this.editorAccents())));
    effect(() => this.store(CUSTOM_THEMES_STORAGE_KEY, JSON.stringify(this.customThemes().map(({ id, name, primary, surface }) => ({ id, name, primary, surface })))));
  }

  /** Bascule entre clair et sombre (pages de connexion) : l'inverse de l'affichage en cours. */
  toggle(): void {
    this.mode.set(this.isDark() ? 'light' : 'dark');
  }

  /** Applique un thème d'Aura (couleur d'accentuation et surface) : quitte le thème d'éditeur. */
  applyTheme(theme: UiTheme): void {
    this.editorThemeId.set(null);
    this.primary.set(theme.primary);
    this.surface.set(theme.surface);
  }

  /** Applique un thème, quel qu'il soit, par son identifiant (liste et menu). */
  selectTheme(id: string): void {
    if (findEditorTheme(id)) {
      this.editorThemeId.set(id);
      return;
    }
    const theme = this.themes().find((item) => item.id === id);
    if (theme) this.applyTheme(theme);
  }

  /** Change la couleur d'accentuation : quitte le thème d'éditeur (« Personnalisé » si aucun thème ne correspond). */
  setPrimary(primary: PrimaryPalette): void {
    this.editorThemeId.set(null);
    this.primary.set(primary);
  }

  /** Change la surface : quitte le thème d'éditeur. */
  setSurface(surface: SurfacePalette): void {
    this.editorThemeId.set(null);
    this.surface.set(surface);
  }

  /** Choisit l'accent du thème d'éditeur en cours (parmi les siens). */
  setEditorAccent(accentId: string): void {
    const editor = this.editorTheme();
    if (!editor?.accents?.some((accent) => accent.id === accentId)) return;
    this.editorAccents.update((accents) => ({ ...accents, [editor.id]: accentId }));
  }

  /** Ajoute un thème au menu de la barre haute, ou l'en retire. */
  toggleMenuTheme(id: string): void {
    const ids = new Set(this.menuThemes());
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    this.setMenu(ids);
  }

  /**
   * Enregistre les couleurs en cours sous un nom (tronqué à 30 caractères) et met le thème dans le menu.
   * Rien n'est enregistré si le nom est vide ou si le thème en cours a déjà un nom (thème de l'application,
   * d'éditeur ou déjà enregistré).
   */
  saveCustomTheme(name: string): UiTheme | null {
    const trimmed = name.trim().slice(0, THEME_NAME_MAX_LENGTH);
    if (!trimmed || this.currentId()) return null;
    const theme: UiTheme = { id: `perso-${Date.now().toString(36)}`, name: trimmed, primary: this.primary(), surface: this.surface(), custom: true };
    this.customThemes.update((themes) => [...themes, theme]);
    this.setMenu(new Set([...this.menuThemes(), theme.id]));
    return theme;
  }

  /** Renomme un thème enregistré (nom vide : rien ne change). */
  renameCustomTheme(id: string, name: string): void {
    const trimmed = name.trim().slice(0, THEME_NAME_MAX_LENGTH);
    if (!trimmed) return;
    this.customThemes.update((themes) => themes.map((theme) => (theme.id === id ? { ...theme, name: trimmed } : theme)));
  }

  /** Supprime un thème enregistré (et le retire du menu). Ses couleurs restent appliquées si c'était le thème en cours. */
  deleteCustomTheme(id: string): void {
    this.customThemes.update((themes) => themes.filter((theme) => theme.id !== id));
    this.setMenu(new Set(this.menuThemes().filter((menuId) => menuId !== id)));
  }

  private setMenu(ids: ReadonlySet<string>): void {
    this.menuThemes.set(this.entries().filter((entry) => ids.has(entry.id)).map((entry) => entry.id));
  }

  private store(key: string, value: string): void {
    try {
      this.storage?.setItem(key, value);
    } catch {
      // Stockage plein ou refusé : le choix reste appliqué pour cette visite.
    }
  }

  private remove(key: string): void {
    try {
      this.storage?.removeItem(key);
    } catch {
      // Stockage refusé : rien à retirer.
    }
  }
}

function safeStorage(view: Window | null): Storage | null {
  try {
    return view?.localStorage ?? null;
  } catch {
    return null;
  }
}

function readStoredMode(storage: Storage | null): ThemeMode {
  try {
    const stored = storage?.getItem(THEME_STORAGE_KEY);
    return stored === 'light' || stored === 'system' ? stored : 'dark';
  } catch {
    return 'dark';
  }
}
