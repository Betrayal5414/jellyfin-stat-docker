import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { ShareMeasurePicker } from './share-measure-picker';

describe('ShareMeasurePicker', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [ShareMeasurePicker], providers: provideTestOptimus() }));

  it('propose Temps et Nombre, change la mesure au clic, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(ShareMeasurePicker);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const buttons = [...element.querySelectorAll<HTMLElement>('[role="button"], button')].filter((button) => ['Temps', 'Nombre'].includes(button.textContent?.trim() ?? ''));
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(['Temps', 'Nombre']);
    buttons[1]!.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.measure()).toBe('count');
    expect(await axeViolations(element)).toEqual([]);
  });
});
