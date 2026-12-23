import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MessageService } from '@openng/optimus-ui/api';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { SetupRecoveryPhrase } from './setup-recovery-phrase';

const WORDS = ['abeille', 'élève', 'zèbre', 'acajou', 'wagon', 'yacht', 'adéquat', 'zeste', 'voyage', 'abolir', 'académie', 'zoologie'];

@Component({
  imports: [SetupRecoveryPhrase],
  template: `<main><h1>Assistant</h1><app-setup-recovery-phrase [words]="words" (done)="done.set(true)" /></main>`,
})
class Host {
  words = WORDS;
  done = signal(false);
}

describe('assistant : phrase de secours', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [Host], providers: [...provideTestOptimus(), MessageService] }));

  it('montre la phrase et ne continue qu’une fois « notée » cochée, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('h2')?.textContent).toContain('Noter la phrase de secours');
    expect(element.textContent).toContain('zoologie');
    expect(await axeViolations(element)).toEqual([]);

    const next = [...element.querySelectorAll('button')].find((b) => b.textContent?.includes('Continuer'))!;
    expect(next.disabled).toBe(true);
    element.querySelector<HTMLInputElement>('#phrase-notee')!.click();
    await fixture.whenStable();
    expect(next.disabled).toBe(false);
    next.click();
    expect(fixture.componentInstance.done()).toBe(true);
  });
});
