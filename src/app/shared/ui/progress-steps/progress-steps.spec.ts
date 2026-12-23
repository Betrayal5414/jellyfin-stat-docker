import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { ProgressSteps } from './progress-steps';

describe('avancement en étapes (stepper Optimus, affichage seul)', () => {
  async function render(active: number, failed = false): Promise<HTMLElement> {
    TestBed.configureTestingModule({ imports: [ProgressSteps], providers: [...provideTestOptimus()] });
    const fixture = TestBed.createComponent(ProgressSteps);
    fixture.componentRef.setInput('labels', ['Compte', 'Jellyfin', 'Fin']);
    fixture.componentRef.setInput('active', active);
    fixture.componentRef.setInput('failed', failed);
    fixture.componentRef.setInput('label', 'Étapes de la configuration');
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const titles = (element: HTMLElement) => [...element.querySelectorAll('.p-step-title')].map((title) => title.textContent?.replace(/\s+/g, ' ').trim());

  it('annonce chaque étape avec son état, dans un groupe nommé, sans violation AXE', async () => {
    const element = await render(1);
    expect(titles(element)).toEqual(['Compte (terminé)', 'Jellyfin (en cours)', 'Fin (à venir)']);
    const group = element.querySelector('.p-stepper');
    expect(group?.getAttribute('role')).toBe('group');
    expect(group?.getAttribute('aria-label')).toBe('Étapes de la configuration');
    expect(element.querySelector('button')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('marque une étape en échec, puis toutes les étapes terminées', async () => {
    expect(titles(await render(2, true))[2]).toBe('Fin (en échec)');
    TestBed.resetTestingModule();
    expect(titles(await render(3))).toEqual(['Compte (terminé)', 'Jellyfin (terminé)', 'Fin (terminé)']);
  });
});
