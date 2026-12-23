import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonDirective, ButtonIcon, ButtonLabel } from '@openng/optimus-ui/button';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';

/** Adresse inconnue : message et retour au tableau de bord. */
@Component({
  selector: 'app-not-found-page',
  imports: [EmptyState, RouterLink, ButtonDirective, ButtonIcon, ButtonLabel],
  templateUrl: './not-found-page.html',
  styleUrl: './not-found-page.css',
})
export class NotFoundPage {}
