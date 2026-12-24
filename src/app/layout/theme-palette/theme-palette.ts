import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Button, ButtonDirective, ButtonIcon, ButtonLabel } from '@openng/optimus-ui/button';
import { Popover } from '@openng/optimus-ui/popover';
import { SelectButton } from '@openng/optimus-ui/selectbutton';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import { ThemeService } from '../../core/theme/theme.service';
import { THEME_MODES } from '../../core/theme/theme-modes';
import type { ThemeEntry } from '../../interfaces/theme-entry';
import { ThemeThumbnail } from '../../shared/ui/theme-thumbnail/theme-thumbnail';
import { SelectionPill } from '../../shared/ui/selection-pill/selection-pill';

/** Identifiant de la ligne « Personnalisé » (mélange qui ne correspond à aucun thème nommé). */
const CUSTOM = 'personnalise';

/**
 * Menu « Apparence » de la barre haute : mode (clair, sombre, système), puis les thèmes choisis pour le
 * menu dans Paramètres → Apparence, avec leur vignette « Aa » ; le thème en cours y figure toujours. Sous
 * un thème d'éditeur qui propose plusieurs accents, ses pastilles (sans nom : infobulle et lecteurs
 * d'écran). Des boutons plutôt que p-listbox : une option de liste ne peut pas contenir d'autres boutons.
 */
@Component({
  selector: 'app-theme-palette',
  imports: [FormsModule, RouterLink, Button, ButtonDirective, ButtonIcon, ButtonLabel, Popover, SelectButton, SelectionPill, Tooltip, ThemeThumbnail],
  templateUrl: './theme-palette.html',
  styleUrl: './theme-palette.css',
})
export class ThemePalette {
  protected accentGroupLabel(theme: string): string {
    return $localize`Couleur d’accentuation de ${theme}:theme:`;
  }

  protected readonly theme = inject(ThemeService);
  protected readonly modes = [...THEME_MODES];
  /** Panneau ouvert (état annoncé sur son bouton). */
  protected readonly open = signal(false);

  protected readonly selectedId = computed(() => this.theme.currentId() ?? CUSTOM);

  /** Thèmes du menu ; le thème en cours, s'il n'en fait pas partie, en tête (« Personnalisé » pour un mélange). */
  protected readonly items = computed<ThemeEntry[]>(() => {
    const ids = new Set(this.theme.menuThemes());
    const items = this.theme.entries().filter((item) => ids.has(item.id));
    const currentId = this.theme.currentId();
    if (currentId && ids.has(currentId)) return items;
    const current = this.theme.entries().find((item) => item.id === currentId);
    return [current ?? { id: CUSTOM, name: $localize`Personnalisé`, kind: 'custom' }, ...items];
  });

  /** Accents du thème d'éditeur en cours, dans le mode affiché. */
  protected readonly accents = computed(() => {
    const dark = this.theme.isDark();
    return (this.theme.editorTheme()?.accents ?? []).map((accent) => ({ id: accent.id, name: accent.name, color: dark ? accent.dark : accent.light }));
  });
}
