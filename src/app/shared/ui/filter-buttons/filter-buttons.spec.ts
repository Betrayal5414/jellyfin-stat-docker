import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { FilterButtons } from './filter-buttons';

describe('FilterButtons', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [FilterButtons], providers: [...provideTestOptimus()] }));

  it('émet « effacer » et « appliquer », sans violation AXE', async () => {
    const fixture = TestBed.createComponent(FilterButtons);
    const events: string[] = [];
    fixture.componentInstance.clear.subscribe(() => events.push('clear'));
    fixture.componentInstance.apply.subscribe(() => events.push('apply'));
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const buttons = [...element.querySelectorAll('button')];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(['Effacer', 'Appliquer']);
    buttons.forEach((button) => button.click());
    expect(events).toEqual(['clear', 'apply']);
    expect(await axeViolations(element)).toEqual([]);
  });
});
