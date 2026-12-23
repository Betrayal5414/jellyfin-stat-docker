import { Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ToggleSwitch } from '@openng/optimus-ui/toggleswitch';

/** Bord et marges : traits entre les lignes sur téléphone, tuiles encadrées au-dessus. */
const BOX = 'flex items-center h-full gap-3 min-h-13 sm:min-h-15 sm:px-3.5 sm:border sm:rounded-md';

/**
 * Utilisateur ou bibliothèque de l'onglet « Exclusions » : image (contenu projeté), nom, précision et
 * interrupteur. Éteint, il ressort en orange.
 */
@Component({
  selector: 'app-exclusion-item',
  imports: [FormsModule, ToggleSwitch],
  templateUrl: './exclusion-item.html',
  styleUrl: './exclusion-item.css',
  host: { '[class]': 'box()' },
})
export class ExclusionItem {
  readonly inputId = input.required<string>();
  readonly name = input.required<string>();
  /** Sous le nom : « Administrateur », « Exclu des statistiques »… */
  readonly note = input<string | null>(null);
  readonly disabled = input(false);
  /** Nom de l'interrupteur pour les lecteurs d'écran. */
  readonly switchLabel = input.required<string>();
  readonly checked = model.required<boolean>();

  protected readonly box = computed(() => `${BOX} ${this.disabled() || this.checked() ? 'border-surface' : 'border-orange-300 dark:border-orange-900'}`);
}
