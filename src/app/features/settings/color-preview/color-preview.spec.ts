import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { ColorPreview } from './color-preview';

describe('ColorPreview', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [ColorPreview], providers: provideTestOptimus() });
  });

  it('montre six graphiques de 1 à 6 couleurs, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(ColorPreview);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect([...element.querySelectorAll('[role="heading"]')].map((title) => title.textContent?.trim())).toEqual([
      '1 couleur',
      '2 couleurs',
      '3 couleurs',
      '4 couleurs',
      '5 couleurs',
      '6 couleurs',
    ]);
    expect(await axeViolations(element)).toEqual([]);
  });
});
