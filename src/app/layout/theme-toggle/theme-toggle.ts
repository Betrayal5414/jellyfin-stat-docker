import { Component, computed, inject } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import { ThemeService } from '../../core/theme/theme.service';

/** Bouton de bascule entre thème sombre et thème clair. */
@Component({
  selector: 'app-theme-toggle',
  imports: [Button, Tooltip],
  templateUrl: './theme-toggle.html',
  styleUrl: './theme-toggle.css',
})
export class ThemeToggle {
  protected readonly theme = inject(ThemeService);
  protected readonly label = computed(() => (this.theme.isDark() ? $localize`Passer au thème clair` : $localize`Passer au thème sombre`));
}
