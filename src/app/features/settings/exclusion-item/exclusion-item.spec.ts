import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { ExclusionItem } from './exclusion-item';

describe('utilisateur ou bibliothèque à exclure', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [ExclusionItem], providers: [...provideTestOptimus()] }));

  async function render(checked: boolean, disabled = false) {
    const fixture = TestBed.createComponent(ExclusionItem);
    fixture.componentRef.setInput('inputId', 'essai');
    fixture.componentRef.setInput('name', 'Alice');
    fixture.componentRef.setInput('note', checked ? null : 'Exclu des statistiques');
    fixture.componentRef.setInput('switchLabel', 'Compter Alice dans les statistiques');
    fixture.componentRef.setInput('checked', checked);
    fixture.componentRef.setInput('disabled', disabled);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('écrit le nom et la précision, sans violation AXE', async () => {
    const { element } = await render(false);
    expect(element.querySelector('label')?.textContent).toContain('Alice');
    expect(element.querySelector('label')?.textContent).toContain('Exclu des statistiques');
    expect(element.className).toContain('border-orange-300');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('change une seule fois quand on touche le nom', async () => {
    const { fixture, element } = await render(true);
    const changes: boolean[] = [];
    fixture.componentInstance.checked.subscribe((value) => changes.push(value));
    element.querySelector<HTMLElement>('label')!.click();
    await fixture.whenStable();
    expect(changes).toEqual([false]);
  });

  it('ne change pas quand il est désactivé', async () => {
    const { element } = await render(false, true);
    expect(element.querySelector<HTMLInputElement>('#essai')?.disabled).toBe(true);
    expect(element.className).not.toContain('border-orange-300');
  });
});
