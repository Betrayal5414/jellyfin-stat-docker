import { Component, output } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';

/**
 * Boutons « Effacer » et « Appliquer » d'un entonnoir de colonne (`p-columnFilter` en menu), à
 * placer dans son gabarit `#filter`. Ceux d'Optimus relancent seulement le chargement du tableau ;
 * ici, c'est la page qui applique (ou efface) le filtre choisi, puis ferme l'entonnoir.
 */
@Component({
  selector: 'app-filter-buttons',
  imports: [Button],
  templateUrl: './filter-buttons.html',
  styleUrl: './filter-buttons.css',
})
export class FilterButtons {
  /** Remettre le filtre de la colonne à zéro. */
  readonly clear = output<void>();
  /** Appliquer les choix faits dans l'entonnoir. */
  readonly apply = output<void>();
}
