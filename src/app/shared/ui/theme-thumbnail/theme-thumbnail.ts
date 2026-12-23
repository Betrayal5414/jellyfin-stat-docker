import { Component, computed, inject, input } from '@angular/core';
import { ThemeService } from '../../../core/theme/theme.service';

/**
 * Vignette « Aa » d'un thème : son fond, « Aa » dans sa couleur d'accentuation, un liseré en clair
 * (une vignette blanche disparaîtrait sur une carte blanche), dans le mode donné. Décorative : le nom du
 * thème est toujours écrit à côté.
 */
@Component({
  selector: 'app-theme-thumbnail',
  templateUrl: './theme-thumbnail.html',
  styleUrl: './theme-thumbnail.css',
  host: { 'aria-hidden': 'true' },
})
export class ThemeThumbnail {
  private readonly theme = inject(ThemeService);
  /** Thème (de l'application, d'éditeur ou enregistré) ; inconnu : les couleurs en cours (« Personnalisé »). */
  readonly themeId = input.required<string>();
  readonly dark = input.required<boolean>();

  protected readonly look = computed(() => this.theme.look(this.themeId(), this.dark()));
}
