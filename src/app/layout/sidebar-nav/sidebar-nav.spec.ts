import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { axeViolations, provideTestOptimus } from '../../../testing/test-helpers';
import { NAV_ITEMS, NAV_SECTIONS } from '../navigation';
import { SidebarNav } from './sidebar-nav';

describe('SidebarNav', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [SidebarNav],
      providers: [provideRouter(NAV_ITEMS.map((item) => ({ path: item.path, children: [] }))), ...provideTestOptimus()],
    });
  });

  async function render(collapsed: boolean) {
    const fixture = TestBed.createComponent(SidebarNav);
    fixture.componentRef.setInput('collapsed', collapsed);
    await TestBed.inject(Router).navigateByUrl('/films');
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('présente les sections et toutes les pages, la page en cours étant signalée, sans violation AXE', async () => {
    const { element } = await render(false);
    expect(element.textContent).toContain(NAV_SECTIONS[0]!.label);
    const links = [...element.querySelectorAll<HTMLAnchorElement>('nav a')];
    expect(links.map((link) => link.textContent?.trim())).toEqual(NAV_ITEMS.map((item) => item.label));
    expect(links.map((link) => link.getAttribute('href'))).toEqual(NAV_ITEMS.map((item) => `/${item.path}`));
    expect(element.querySelector('nav a[aria-current="page"]')?.textContent?.trim()).toBe('Films');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('réduit, ne garde que les icônes avec des libellés accessibles', async () => {
    const { element } = await render(true);
    // Libellés et titres restent dans la page (pour l'animation) ; le CSS les masque une fois réduit.
    expect(element.classList).toContain('collapsed');
    const links = [...element.querySelectorAll<HTMLAnchorElement>('nav a')];
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual(NAV_ITEMS.map((item) => item.label));
    expect(await axeViolations(element)).toEqual([]);
  });

  it('sépare les groupes par un trait, sauf le premier, et garde les éléments en passant d’un état à l’autre', async () => {
    const { fixture, element } = await render(false);
    expect(element.querySelectorAll('.section-divider')).toHaveLength(NAV_SECTIONS.length - 1);
    const before = element.querySelector('nav a');
    fixture.componentRef.setInput('collapsed', true);
    await fixture.whenStable();
    expect(element.querySelectorAll('.section-divider')).toHaveLength(NAV_SECTIONS.length - 1);
    // Mêmes éléments : p-menu ne reconstruit pas la liste, l'animation CSS peut se jouer.
    expect(element.querySelector('nav a')).toBe(before);
  });

  it('signale le choix d’une page (fermeture du tiroir sur mobile)', async () => {
    const { fixture, element } = await render(false);
    const navigate = vi.fn();
    fixture.componentInstance.navigate.subscribe(navigate);
    element.querySelector<HTMLAnchorElement>('nav a')!.click();
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledTimes(1);
  });
});
