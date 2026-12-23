import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { ThemeNameDialog } from './theme-name-dialog';

@Component({
  imports: [ThemeNameDialog],
  template: `<app-theme-name-dialog [(visible)]="open" header="Renommer le thème" submitLabel="Renommer" initialName="Doré" (saved)="saved.set($event)" />`,
})
class Host {
  readonly open = signal(false);
  readonly saved = signal<string | null>(null);
}

describe('fenêtre du nom d’un thème', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [Host], providers: provideTestOptimus() }));

  async function open() {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.open.set(true);
    await fixture.whenStable();
    const dialog = document.body.querySelector<HTMLElement>('.p-dialog')!;
    const field = dialog.querySelector<HTMLInputElement>('#nom-theme')!;
    const submit = [...dialog.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Renommer')!;
    return { fixture, dialog, field, submit };
  }

  it('propose le nom actuel et renvoie le nom saisi sans espaces autour, sans violation AXE', async () => {
    const { fixture, dialog, field, submit } = await open();
    expect(field.value).toBe('Doré');
    expect(await axeViolations(dialog)).toEqual([]);
    field.value = '  Or pâle  ';
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    submit.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.saved()).toBe('Or pâle');
    expect(fixture.componentInstance.open()).toBe(false);
  });

  it('refuse un nom vide', async () => {
    const { fixture, field, submit } = await open();
    field.value = '   ';
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(submit.disabled).toBe(true);
    field.closest('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
    expect(fixture.componentInstance.saved()).toBeNull();
    fixture.destroy();
  });
});
