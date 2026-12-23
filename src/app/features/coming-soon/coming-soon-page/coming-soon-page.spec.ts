import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { NAV_ITEMS } from '../../../layout/navigation';
import { ComingSoonPage } from './coming-soon-page';

describe('ComingSoonPage', () => {
  it('présente la page à venir et sa phase, sans violation AXE', async () => {
    TestBed.configureTestingModule({ imports: [ComingSoonPage], providers: provideTestOptimus() });
    const item = NAV_ITEMS.find((entry) => entry.path === 'historique')!;
    const fixture = TestBed.createComponent(ComingSoonPage);
    fixture.componentRef.setInput('navItem', item);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('h1')?.textContent).toBe('Historique');
    expect(element.textContent).toContain('Bientôt disponible');
    expect(element.textContent).toContain(item.description);
    expect(element.textContent).toContain('phase 14');
    expect(await axeViolations(element)).toEqual([]);
  });
});
