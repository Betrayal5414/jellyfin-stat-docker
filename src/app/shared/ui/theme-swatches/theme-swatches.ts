import { Component, computed, inject, input } from '@angular/core';
import { Fieldset } from '@openng/optimus-ui/fieldset';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import { PRIMARY_PALETTES, SURFACE_PALETTES } from '../../../core/theme/palettes';
import { ThemeService } from '../../../core/theme/theme.service';

/**
 * Couleur d'accentuation et surface, en pastilles sur une ligne tant que la place le permet
 * (Paramètres → Apparence). Chaque rangée est un groupe de boutons radio natifs (flèches du clavier,
 * lecteurs d'écran) : Optimus n'a pas de sélecteur de palette en pastilles. Le choix s'applique aussitôt.
 * Avec un thème d'éditeur, ses couleurs sont fixées : rien n'est affiché, sauf les accents qu'il propose
 * (Ayu, Catppuccin, Everforest, Monokai), à la place des couleurs d'Aura.
 */
@Component({
  selector: 'app-theme-swatches',
  imports: [Fieldset, Tooltip],
  templateUrl: './theme-swatches.html',
  styleUrl: './theme-swatches.css',
})
export class ThemeSwatches {
  protected readonly accentPt = { contentContainer: { 'aria-label': $localize`Couleur d’accentuation` } };
  protected readonly surfacePt = { contentContainer: { 'aria-label': $localize`Couleur de surface` } };
  /** Préfixe des noms des groupes de boutons radio : unique dans la page (deux instances peuvent coexister). */
  readonly name = input.required<string>();
  protected readonly theme = inject(ThemeService);
  protected readonly primaries = PRIMARY_PALETTES;
  protected readonly surfaces = SURFACE_PALETTES;
  /** Accents du thème d'éditeur en cours, dans le mode affiché (aucun : couleurs d'Aura). */
  protected readonly editorAccents = computed(() => {
    const dark = this.theme.isDark();
    return (this.theme.editorTheme()?.accents ?? []).map((accent) => ({ id: accent.id, name: accent.name, swatch: dark ? accent.dark : accent.light }));
  });
}
