import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MessageService } from '@openng/optimus-ui/api';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { RecoveryPhrase, recoveryPhraseText } from './recovery-phrase';

const WORDS = ['abeille', 'élève', 'zèbre', 'acajou', 'wagon', 'yacht', 'adéquat', 'zeste', 'voyage', 'abolir', 'académie', 'zoologie'];

@Component({
  imports: [RecoveryPhrase],
  template: `<main><h1>Phrase</h1><app-recovery-phrase [words]="words" /></main>`,
})
class Host {
  words = WORDS;
}

describe('RecoveryPhrase', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [Host], providers: [...provideTestOptimus(), MessageService] }));

  it('montre les 12 mots numérotés, avec de quoi les garder, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const items = [...element.querySelectorAll('li')].map((li) => [...li.querySelectorAll('span')].map((span) => span.textContent?.trim()).join(' '));
    expect(items).toHaveLength(12);
    expect(items[0]).toBe('1 abeille');
    expect(items[11]).toBe('12 zoologie');
    expect(element.textContent).toContain('Copier');
    expect(element.textContent).toContain('Télécharger');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('copie la phrase, mots séparés par une espace', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const add = vi.spyOn(TestBed.inject(MessageService), 'add');
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.includes('Copier'))?.click();
    await fixture.whenStable();
    expect(writeText).toHaveBeenCalledWith(WORDS.join(' '));
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success' }));
    Reflect.deleteProperty(window.navigator, 'clipboard');
  });

  it('met dans le fichier la phrase sur une ligne, puis les mots numérotés', () => {
    const lines = recoveryPhraseText(WORDS).split('\n');
    expect(lines).toContain(WORDS.join(' '));
    expect(lines).toContain(' 1. abeille');
    expect(lines).toContain('12. zoologie');
  });
});
