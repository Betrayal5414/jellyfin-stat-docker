import { Component } from '@angular/core';

/**
 * Nom de l'application écrit comme dans le logo : Poppins grasse (fournie avec l'application, voir
 * `src/fonts/`), « Stat » dans la couleur d'accentuation (nuance 400 en sombre, 600 en clair).
 * Le texte reste du texte : il est lu tel quel, « Jellyfin Stat » (même nom que `APP_NAME`).
 */
@Component({
  selector: 'app-wordmark',
  templateUrl: './wordmark.html',
  styleUrl: './wordmark.css',
})
export class Wordmark {}
