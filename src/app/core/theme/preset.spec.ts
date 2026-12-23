import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { Component } from '@angular/core';
import { SelectButton } from '@openng/optimus-ui/selectbutton';
import { provideTestOptimus } from '../../../testing/test-helpers';

@Component({
  imports: [FormsModule, SelectButton],
  template: `<p-selectbutton [options]="['Un', 'Deux']" [ngModel]="'Un'" ariaLabelledBy="x" />`,
})
class Host {}

describe('preset de l’application', () => {
  it('garde aux sélecteurs les couleurs de texte « accent doux » et laisse les boutons transparents', async () => {
    TestBed.configureTestingModule({ imports: [Host], providers: provideTestOptimus() });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const css = [...document.querySelectorAll('style')].map((style) => style.textContent ?? '').join('\n');
    expect(css).toMatch(/--p-togglebutton-checked-color:\s*var\(--p-primary-800\)/);
    expect(css).toMatch(/--p-togglebutton-color:\s*var\(--p-surface-600\)/);
    expect(css).toMatch(/--p-togglebutton-checked-color:\s*var\(--p-primary-300\)/);
    // Bandeau et pastille sont dessinés par SelectionPill : les boutons n'ont plus de fond.
    expect(css).toMatch(/--p-togglebutton-background:\s*transparent/);
    expect(css).toMatch(/--p-togglebutton-content-checked-background:\s*transparent/);
  });
});
