import { TestBed } from '@angular/core/testing';
import { axeViolations } from '../../../../testing/test-helpers';
import { PlayingBars } from './playing-bars';

describe('PlayingBars', () => {
  it('dessine trois barres décoratives, masquées aux lecteurs d’écran, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(PlayingBars);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.getAttribute('aria-hidden')).toBe('true');
    expect(element.querySelectorAll('.bar')).toHaveLength(3);
    expect(await axeViolations(element)).toEqual([]);
  });
});
