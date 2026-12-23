import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { EmptyState } from './empty-state';

@Component({
  imports: [EmptyState],
  template: `
    <main>
      <h1>Page</h1>
      <app-empty-state icon="ti ti-mood-empty" title="Aucune lecture" message="Rien sur cette période.">
        <a href="/">Revenir</a>
      </app-empty-state>
    </main>
  `,
})
class Host {}

describe('EmptyState', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [Host], providers: provideTestOptimus() }));

  it('affiche titre, message et actions, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('app-empty-state h2')?.textContent).toBe('Aucune lecture');
    expect(element.textContent).toContain('Rien sur cette période.');
    expect(element.querySelector('app-empty-state a')?.textContent).toBe('Revenir');
    expect(await axeViolations(element)).toEqual([]);
  });
});
