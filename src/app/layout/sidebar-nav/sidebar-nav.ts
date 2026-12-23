import { Component, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import type { MenuItem } from '@openng/optimus-ui/api';
import { Menu } from '@openng/optimus-ui/menu';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import { NAV_SECTIONS } from '../navigation';

/**
 * Menu de navigation (p-menu d'Optimus), utilisé dans la barre latérale (ordinateur) et dans le
 * tiroir (mobile). Réduit, il n'affiche que les icônes ; le libellé passe en info-bulle.
 *
 * Le modèle ne dépend pas de l'état réduit : p-menu garde ainsi les mêmes éléments, et le repli
 * s'anime en CSS (libellés estompés, titres enroulés), comme dans qui.
 */
@Component({
  selector: 'app-sidebar-nav',
  imports: [Menu, RouterLink, RouterLinkActive, Tooltip],
  templateUrl: './sidebar-nav.html',
  styleUrl: './sidebar-nav.css',
  host: { '[class.collapsed]': 'collapsed()' },
})
export class SidebarNav {
  readonly collapsed = input(false);
  /** Émis au choix d'une page (ferme le tiroir sur mobile). */
  readonly navigate = output<void>();

  /**
   * Fond et bordure du menu retirés : il se fond dans la barre latérale. La marge latérale de la liste
   * (0.25rem dans Aura) est retirée pour que les liens prennent toute la largeur et que les icônes
   * tombent au centre de la barre réduite. La marge des titres de section passe dans le gabarit, pour
   * s'enrouler avec eux.
   */
  protected readonly menuTokens = {
    root: { background: 'transparent', borderColor: 'transparent' },
    list: { padding: '0.25rem 0' },
    submenuLabel: { padding: '0' },
  };

  protected readonly model: MenuItem[] = NAV_SECTIONS.map((section) => ({
    label: section.label,
    items: section.items.map((item) => ({
      label: item.label,
      icon: item.icon,
      routerLink: ['/', item.path],
      command: () => this.navigate.emit(),
    })),
  }));
}
