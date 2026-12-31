import { TestBed } from '@angular/core/testing';
import { axeViolations } from '../../../../testing/test-helpers';
import { PercentRing } from './percent-ring';

describe('PercentRing', () => {
  it('dessine la part, écrit sa valeur et la décrit aux lecteurs d’écran', async () => {
    const fixture = TestBed.createComponent(PercentRing);
    fixture.componentRef.setInput('percent', 25);
    fixture.componentRef.setInput('label', '25 % de la place');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent?.trim()).toBe('25 %');
    expect(element.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('25 % de la place');
    const [drawn, length] = element.querySelector('.completion-ring__value')!.getAttribute('stroke-dasharray')!.split(' ').map(Number) as [number, number];
    expect(drawn / length).toBeCloseTo(0.25);
    expect(await axeViolations(element)).toEqual([]);

    fixture.componentRef.setInput('percent', 0);
    await fixture.whenStable();
    expect(element.querySelector('.completion-ring__value')).toBeNull();
  });
});
