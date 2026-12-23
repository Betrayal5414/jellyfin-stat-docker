import { definePreset } from '@openng/optimus-ui-themes';
import Aura from '@openng/optimus-ui-themes/aura';
import type { ThemeScales } from '../../interfaces/theme-scales';
import { DEFAULT_PRIMARY, DEFAULT_SURFACE } from './palettes';
import { themeScales } from './theme-scales';

/**
 * Sélecteurs (p-selectbutton, faits de togglebutton) : bandeau visible autour du groupe, option choisie
 * sur un fond teinté par la couleur d'accentuation (variante « accent doux », choix de l'utilisateur du
 * 25/11/2026). Contrastes vérifiés pour les 17 accents et les 5 surfaces : texte de l'option choisie
 * 6,4:1 au moins en clair (accent 800 sur accent 100) et 5,7:1 en sombre (accent 300 sur le fond teinté) ;
 * options non choisies 6,9:1 en clair (surface 600, au lieu de 500 chez Aura : 4,3:1) et 5,7:1 en sombre.
 *
 * Depuis la glissade de la pastille (21/12/2026), les boutons sont transparents : le bandeau (surface 100
 * en clair, 800 en sombre) et le fond teinté de l'option choisie, qui glisse d'une option à l'autre, sont
 * dessinés par la directive `SelectionPill` (styles.css, « Sélecteurs : bandeau et pastille »). Ici ne
 * restent que les couleurs du texte et des icônes.
 */
const TOGGLE_BUTTON = {
  colorScheme: {
    light: {
      root: {
        background: 'transparent',
        borderColor: 'transparent',
        hoverBackground: 'transparent',
        checkedBackground: 'transparent',
        checkedBorderColor: 'transparent',
        color: '{surface.600}',
        hoverColor: '{surface.800}',
        checkedColor: '{primary.800}',
      },
      content: { checkedBackground: 'transparent', checkedShadow: 'none' },
      icon: { color: '{surface.600}', hoverColor: '{surface.800}', checkedColor: '{primary.800}' },
    },
    dark: {
      root: {
        background: 'transparent',
        borderColor: 'transparent',
        hoverBackground: 'transparent',
        checkedBackground: 'transparent',
        checkedBorderColor: 'transparent',
        color: '{surface.400}',
        hoverColor: '{surface.200}',
        checkedColor: '{primary.300}',
      },
      content: { checkedBackground: 'transparent', checkedShadow: 'none' },
      icon: { color: '{surface.400}', hoverColor: '{surface.200}', checkedColor: '{primary.300}' },
    },
  },
};

/** Gammes du thème par défaut (violet et slate). */
const DEFAULT_SCALES = themeScales({ primary: DEFAULT_PRIMARY, surface: DEFAULT_SURFACE, editor: null, accent: null }, true);

/**
 * Preset de l'application : Aura, avec la gamme de la couleur d'accentuation (primaire) et les surfaces du
 * thème (violet et slate par défaut). Le démarrage construit le preset avec le thème mémorisé (aucun
 * flash) ; ThemeService change ensuite les gammes sans recharger la page.
 */
export function createAppPreset(scales: ThemeScales = DEFAULT_SCALES) {
  return definePreset(Aura, {
    semantic: {
      primary: scales.primary,
      colorScheme: {
        light: { surface: scales.surface.light },
        dark: { surface: scales.surface.dark },
      },
    },
    components: { togglebutton: TOGGLE_BUTTON },
  });
}

/** Preset par défaut (violet et slate), utilisé par les tests. */
export const AppPreset = createAppPreset();

/** Classe posée sur <html> pour le thème sombre (voir index.html et styles.css). */
export const DARK_MODE_CLASS = 'app-dark';
