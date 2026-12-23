import { Component, input } from '@angular/core';
import type { NavItem } from '../../../interfaces/nav-item';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';

/** Page pas encore construite : présente ce qu'elle contiendra et la phase qui la livrera. */
@Component({
  selector: 'app-coming-soon-page',
  imports: [EmptyState],
  templateUrl: './coming-soon-page.html',
  styleUrl: './coming-soon-page.css',
})
export class ComingSoonPage {
  /** Fourni par la route (`data.navItem`). */
  readonly navItem = input.required<NavItem>();
}
