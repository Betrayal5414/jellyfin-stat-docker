import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { jellyfinSettings, liveStatus, syncStatus } from '../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus, stubResizeObserver } from '../../../testing/test-helpers';
import { AuthService } from '../../core/auth/auth.service';
import { routes } from '../../app.routes';
import { NAV_ITEMS } from '../navigation';
import { Shell } from './shell';

// Le premier test charge à la demande la page Paramètres (et tous ses onglets) : sous la charge de la
// série complète, cette première compilation dépasse parfois le délai par défaut de 5 s.
describe('coque de l’application', { timeout: 15_000 }, () => {
  const logout = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    // La page Paramètres (onglets défilants) sert de page ouverte.
    stubResizeObserver();
    TestBed.configureTestingModule({
      imports: [Shell],
      providers: [
        provideRouter(routes.find((route) => route.path === '')!.children!, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        ...provideTestOptimus(),
        { provide: AuthService, useValue: { user: signal({ id: 'account', name: 'Alice' }), logout } },
      ],
    });
  });

  async function render(url: string) {
    const fixture = TestBed.createComponent(Shell);
    await TestBed.inject(Router).navigateByUrl(url);
    // Onglet Jellyfin de la page Paramètres : ses requêtes doivent aboutir pour que la page soit stable.
    const http = TestBed.inject(HttpTestingController);
    for (let round = 0; round < 3; round += 1) {
      TestBed.tick();
      for (const request of http.match('api/v1/settings/jellyfin')) request.flush(jellyfinSettings);
      for (const request of http.match('api/v1/live/status')) request.flush(liveStatus);
      // Bilan de la connexion : test de la connexion enregistrée et état des tâches.
      for (const request of http.match('api/v1/settings/jellyfin/test')) {
        request.flush({ ok: true, latencyMs: 42, server: { id: 'srv', name: 'Maison', version: '12.4.0' }, userCount: 15, capabilities: { supported: true, sessionsWebSocket: true }, warnings: [] });
      }
      for (const request of http.match('api/v1/sync/status')) request.flush(syncStatus);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('présente toutes les pages du menu, la page en cours étant signalée', async () => {
    const { element } = await render('/parametres');
    const links = [...element.querySelectorAll<HTMLAnchorElement>('aside nav a')];
    expect(links.map((link) => link.textContent?.trim())).toEqual(NAV_ITEMS.map((item) => item.label));
    const current = element.querySelector('aside nav a[aria-current="page"]');
    expect(current?.textContent?.trim()).toBe('Paramètres');
    expect(element.querySelector('main h1')?.textContent).toBe('Paramètres');
  });

  it('garde « Utilisateurs » actif sur la fiche d’un utilisateur', async () => {
    const id = 'b1'.padEnd(32, '0');
    const fixture = TestBed.createComponent(Shell);
    await TestBed.inject(Router).navigateByUrl(`/utilisateurs/${id}`);
    TestBed.tick();
    // La fiche attend sa requête : une réponse 404 suffit (message « introuvable »).
    TestBed.inject(HttpTestingController)
      .expectOne(`api/v1/users/${id}/stats`)
      .flush({ error: { code: 'NOT_FOUND', message: 'Utilisateur introuvable.' } }, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('aside nav a[aria-current="page"]')?.textContent?.trim()).toBe('Utilisateurs');
    expect(element.querySelector('main h1')?.textContent).toBe('Utilisateur introuvable');
  });

  it('signale une nouvelle version par une icône à pastille, qui mène à « À propos »', async () => {
    localStorage.setItem('jfs-update-notified', '0.9');
    const { fixture, element } = await render('/parametres');
    const http = TestBed.inject(HttpTestingController);
    expect(element.querySelector('p-overlaybadge')).toBeNull();
    for (const request of http.match('api/v1/updates')) {
      request.flush({ updateAvailable: true, latest: { version: '0.9' }, currentVersion: '0.8' });
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    const button = element.querySelector<HTMLButtonElement>('p-overlaybadge button');
    expect(button?.getAttribute('aria-label')).toBe('Version 0.9 disponible : voir la mise à jour');
    // Le clic demande l'onglet « À propos » (la page elle-même n'est pas chargée ici).
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button?.click();
    expect(navigate).toHaveBeenCalledWith(['/parametres'], { queryParams: { onglet: 'a-propos' } });
  });

  it('propose un lien d’évitement, le nom de l’utilisateur et ne présente aucune violation AXE', async () => {
    const { element } = await render('/parametres');
    expect(element.querySelector('a.skip-link')?.getAttribute('href')).toBe('#contenu');
    expect(element.querySelector('main#contenu')).not.toBeNull();
    expect(element.querySelector('[aria-label="Compte de Alice"]')).not.toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('réduit le menu en icônes avec des libellés accessibles, et mémorise ce choix', async () => {
    const { fixture, element } = await render('/parametres');
    element.querySelector<HTMLButtonElement>('aside [aria-label="Réduire le menu"] button, aside button[aria-label="Réduire le menu"]')!.click();
    await fixture.whenStable();
    expect(element.querySelector('aside')?.classList).toContain('sidebar--collapsed');
    expect(element.querySelector('aside app-sidebar-nav')?.classList).toContain('collapsed');
    const links = [...element.querySelectorAll<HTMLAnchorElement>('aside nav a')];
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual(NAV_ITEMS.map((item) => item.label));
    TestBed.tick();
    expect(localStorage.getItem('jfs-sidebar-collapsed')).toBe('1');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('place le bouton de repli en haut de la barre et passe la marque dans la barre haute une fois réduite', async () => {
    const { fixture, element } = await render('/parametres');
    expect(element.querySelector('aside .sidebar__header .brand__name')?.textContent).toBe('Jellyfin Stat');
    expect(element.querySelector('.topbar__brand--shown')).toBeNull();
    element.querySelector<HTMLButtonElement>('aside .sidebar__header button[aria-label="Réduire le menu"]')!.click();
    await fixture.whenStable();
    expect(element.querySelector('aside .sidebar__header button[aria-label="Déplier le menu"]')).not.toBeNull();
    expect(element.querySelector('header .topbar__brand--shown .brand__name')?.textContent).toBe('Jellyfin Stat');
  });

  it('fait de chaque marque (logo et nom) un lien vers le tableau de bord', async () => {
    const { element } = await render('/parametres');
    for (const selector of ['aside .sidebar__header app-brand a', 'header app-brand a']) {
      const link = element.querySelector<HTMLAnchorElement>(selector);
      expect(link?.getAttribute('href')).toBe('/tableau-de-bord');
      expect(link?.querySelector('app-logo')).not.toBeNull();
    }
  });

  it('fait retomber les barres de la marque, replie la barre, puis fait monter celles de la barre haute', async () => {
    const order: string[] = [];
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      writable: true,
      value(this: Element, _keyframes: Keyframe[], options: KeyframeAnimationOptions) {
        const collapsed = document.querySelector('aside')?.classList.contains('sidebar--collapsed') ?? false;
        const place = this.closest('header') ? 'haut' : 'côté';
        order.push(`${place}:${this.classList.contains('logo__bar') ? 'barre' : this.tagName.toLowerCase()}:${options.delay ?? 0}:${collapsed ? 'réduite' : 'ouverte'}`);
        return { finished: Promise.resolve(), cancel: () => undefined } as unknown as Animation;
      },
    });
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, writable: true, value: () => [] });
    try {
      const { fixture, element } = await render('/parametres');
      element.querySelector<HTMLButtonElement>('aside .sidebar__header button[aria-label="Réduire le menu"]')!.click();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
      // Chute des barres de la barre latérale, encore ouverte, la plus à droite d’abord.
      expect(order[0]).toBe('côté:barre:320:ouverte');
      expect(order.indexOf('côté:barre:140:ouverte')).toBeLessThan(order.findIndex((step) => step.startsWith('haut:')));
      expect(order.filter((step) => step.startsWith('haut:barre'))).toHaveLength(5);
      // La montée attend la fin du changement de taille de la barre (0,5 s).
      expect(order.find((step) => step.startsWith('haut:barre'))).toMatch(/^haut:barre:480:/);
      expect(element.querySelector('aside')?.classList).toContain('sidebar--collapsed');
    } finally {
      delete (Element.prototype as Partial<Element>).animate;
      delete (Element.prototype as Partial<Element>).getAnimations;
    }
  });

  it('affiche une page introuvable pour une adresse inconnue', async () => {
    const { element } = await render('/nimporte-quoi');
    expect(element.querySelector('main h1')?.textContent).toBe('Page introuvable');
    expect(await axeViolations(element)).toEqual([]);
  });
});
