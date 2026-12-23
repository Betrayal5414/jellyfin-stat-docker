import { TestBed } from '@angular/core/testing';
import type { SaveState } from '../../../interfaces/save-state';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { SaveCard } from './save-card';

describe('carte d’enregistrement', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [SaveCard], providers: [...provideTestOptimus()] }));

  async function render(state: SaveState, canSave = false) {
    const fixture = TestBed.createComponent(SaveCard);
    fixture.componentRef.setInput('state', state);
    fixture.componentRef.setInput('title', 'Titre');
    fixture.componentRef.setInput('detail', 'Détail');
    fixture.componentRef.setInput('canSave', canSave);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, element, buttons: [...element.querySelectorAll<HTMLButtonElement>('button')] };
  }

  it('à jour : rien à enregistrer ni à annuler, sans violation AXE', async () => {
    const { element, buttons } = await render('ok');
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(['Enregistrer']);
    expect(buttons[0]!.disabled).toBe(true);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('modifiée : annule ou enregistre, sans violation AXE', async () => {
    const { fixture, element, buttons } = await render('dirty', true);
    const calls: string[] = [];
    fixture.componentInstance.cancelled.subscribe(() => calls.push('annuler'));
    fixture.componentInstance.saved.subscribe(() => calls.push('enregistrer'));
    buttons.forEach((button) => button.click());
    expect(calls).toEqual(['annuler', 'enregistrer']);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('propose de réessayer après un échec, et montre le travail en cours', async () => {
    expect((await render('error', true)).buttons.at(-1)?.textContent).toContain('Réessayer');
    expect((await render('rebuild')).element.querySelector('p-progressbar')).not.toBeNull();
  });
});
