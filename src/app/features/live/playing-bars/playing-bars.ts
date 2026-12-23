import { Component } from '@angular/core';

/**
 * Lecture en cours : trois petites barres qui montent et descendent, comme un égaliseur (rappel du logo),
 * à la place de l'icône ▶ des lectures en direct. Décoratif : l'état est écrit pour les lecteurs d'écran
 * à côté. Barres figées à des hauteurs différentes quand le système demande moins d'animations.
 */
@Component({
  selector: 'app-playing-bars',
  templateUrl: './playing-bars.html',
  styleUrl: './playing-bars.css',
  host: { 'aria-hidden': 'true', class: 'text-primary' },
})
export class PlayingBars {}
