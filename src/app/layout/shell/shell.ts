import { DOCUMENT } from '@angular/common';
import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import type { MenuItem } from '@openng/optimus-ui/api';
import { Avatar } from '@openng/optimus-ui/avatar';
import { Button } from '@openng/optimus-ui/button';
import { Drawer } from '@openng/optimus-ui/drawer';
import { Menu } from '@openng/optimus-ui/menu';
import { OverlayBadge } from '@openng/optimus-ui/overlaybadge';
import { Toolbar } from '@openng/optimus-ui/toolbar';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import { AuthService } from '../../core/auth/auth.service';
import { pollWhileVisible } from '../../core/polling/poll-while-visible';
import { UpdatesService } from '../../core/updates/updates.service';
import { Brand } from '../brand/brand';
import { SidebarNav } from '../sidebar-nav/sidebar-nav';
import { ThemePalette } from '../theme-palette/theme-palette';

const COLLAPSED_STORAGE_KEY = 'jfs-sidebar-collapsed';

/** Attente avant la montée des barres de la marque : la barre latérale a fini de changer de taille (0,5 s). */
const BRAND_REVEAL_DELAY_MS = 480;

/**
 * Coque de l'application : barre latérale (repliable sur grand écran, tiroir sur mobile), barre haute
 * (p-toolbar : couleurs, thème, utilisateur, déconnexion) et zone de contenu. Comme dans qui, le bouton de repli
 * est en haut de la barre latérale ; réduite, elle ne garde que les icônes et la marque passe dans la
 * barre haute.
 */
@Component({
  selector: 'app-shell',
  imports: [Brand, RouterOutlet, Avatar, Button, Drawer, Menu, OverlayBadge, Toolbar, Tooltip, SidebarNav, ThemePalette],
  templateUrl: './shell.html',
  styleUrl: './shell.css',
  host: { '(window:scroll)': 'onScroll()' },
})
export class Shell {
  protected readonly text = { expand: $localize`Déplier le menu`, collapse: $localize`Réduire le menu`, menu: $localize`Menu` };
  protected readonly accountLabel = computed(() => $localize`Compte de ${this.userName()}:user:`);

  protected updateLabel(version: string | null): string {
    return $localize`Version ${version}:version: disponible : voir la mise à jour`;
  }

  protected updateTooltip(version: string | null): string {
    return $localize`Version ${version}:version: disponible`;
  }

  private readonly auth = inject(AuthService);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  protected readonly updates = inject(UpdatesService);
  /** Nouvelle version : état relu au chargement puis toutes les 30 min (onglet visible). */
  protected readonly updatesPolling = pollWhileVisible(() => void this.updates.refresh(), 30 * 60_000);

  /**
   * Barre haute : transparente, sans bordure ni arrondi. Le fond flouté et la bordure basse sont posés
   * par la coque dès que la page défile.
   */
  protected readonly toolbarTokens = { root: { background: 'transparent', borderColor: 'transparent', borderRadius: '0' } };
  /** Page défilée : la barre haute prend son fond flouté. */
  protected readonly scrolled = signal(isScrolled(this.document));
  protected readonly drawerOpen = signal(false);
  /** Menu du compte ouvert (état annoncé sur son bouton). */
  protected readonly userMenuOpen = signal(false);
  protected readonly collapsed = signal(readCollapsed(this.document));
  private readonly sidebarBrand = viewChild.required('sidebarBrand', { read: Brand });
  private readonly topbarBrand = viewChild.required('topbarBrand', { read: Brand });
  /** Repli ou dépli en cours : un nouveau clic attend la fin de l'effet. */
  private toggling = false;
  protected readonly userName = computed(() => this.auth.user()?.name ?? '');
  protected readonly initial = computed(() => this.userName().trim().charAt(0).toUpperCase() || '?');
  protected readonly userMenuItems = computed<MenuItem[]>(() => [
    {
      label: $localize`Compte de l’application`,
      items: [
        { label: $localize`Changer le mot de passe`, icon: 'ti ti-key', routerLink: '/parametres', queryParams: { onglet: 'compte' } },
        { label: $localize`Se déconnecter`, icon: 'ti ti-logout', command: () => void this.auth.logout() },
      ],
    },
  ]);

  constructor() {
    void this.updates.refresh();
    effect(() => {
      const collapsed = this.collapsed();
      try {
        this.document.defaultView?.localStorage.setItem(COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
      } catch {
        // Préférence non mémorisée (stockage indisponible).
      }
    });
  }

  protected openUpdates(): void {
    void this.router.navigate(['/parametres'], { queryParams: { onglet: 'a-propos' } });
  }

  /**
   * Replie ou déplie la barre latérale. Effet « égaliseur » : les barres de la marque qui s'en va
   * retombent, la barre change de taille, puis celle qui arrive fait monter ses barres. Sans animation si
   * le système en demande moins, ou si le navigateur ne sait pas animer (tests).
   */
  protected async toggleCollapsed(): Promise<void> {
    if (this.toggling) return;
    const collapsing = !this.collapsed();
    const leaving = collapsing ? this.sidebarBrand() : this.topbarBrand();
    const arriving = collapsing ? this.topbarBrand() : this.sidebarBrand();
    if (!this.canAnimate()) {
      leaving.stop();
      arriving.stop();
      this.collapsed.set(collapsing);
      return;
    }
    this.toggling = true;
    try {
      await leaving.hide();
      this.collapsed.set(collapsing);
      await arriving.reveal(BRAND_REVEAL_DELAY_MS);
    } finally {
      this.toggling = false;
    }
  }

  private canAnimate(): boolean {
    const view = this.document.defaultView;
    return typeof this.document.body.animate === 'function' && !view?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  protected onScroll(): void {
    this.scrolled.set(isScrolled(this.document));
  }

  /** Le lien d'évitement place le focus clavier sur le contenu principal. */
  protected focusContent(event: Event): void {
    event.preventDefault();
    this.document.getElementById('contenu')?.focus();
  }
}

function isScrolled(document: Document): boolean {
  return (document.defaultView?.scrollY ?? 0) > 0;
}

function readCollapsed(document: Document): boolean {
  try {
    return document.defaultView?.localStorage.getItem(COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
