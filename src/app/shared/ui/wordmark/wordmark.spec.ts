import { TestBed } from '@angular/core/testing';
import { APP_NAME } from '../../../layout/navigation';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { Wordmark } from './wordmark';

describe('Wordmark', () => {
  it('écrit le nom de l’application, « Stat » à part pour sa couleur', async () => {
    TestBed.configureTestingModule({ providers: [provideTestOptimus()] });
    const fixture = TestBed.createComponent(Wordmark);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent?.trim()).toBe(APP_NAME);
    expect(element.querySelector('.wordmark__stat')?.textContent).toBe('Stat');
    expect(await axeViolations(element)).toEqual([]);
  });
});
