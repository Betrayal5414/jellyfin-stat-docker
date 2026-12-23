import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { UserAvatar } from './user-avatar';

const USER = 'b1'.padEnd(32, '0');

describe('UserAvatar', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [UserAvatar], providers: provideTestOptimus() }));

  async function render(name: string, imageTag: string | null) {
    const fixture = TestBed.createComponent(UserAvatar);
    fixture.componentRef.setInput('userId', USER);
    fixture.componentRef.setInput('name', name);
    fixture.componentRef.setInput('imageTag', imageTag);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('affiche l’initiale sans photo, sans requête d’image', async () => {
    const { element } = await render('élodie', null);
    expect(element.textContent?.trim()).toBe('É');
    expect(element.querySelector('img')).toBeNull();
    expect(element.getAttribute('aria-hidden')).toBe('true');
  });

  it('affiche la photo relayée, puis l’initiale si elle ne se charge pas, sans violation AXE', async () => {
    const { fixture, element } = await render('Alice', 'f00d');
    const image = element.querySelector('img');
    expect(image?.getAttribute('src')).toBe(`api/v1/images/users/${USER}?tag=f00d`);
    expect(await axeViolations(element)).toEqual([]);

    image?.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    expect(element.querySelector('img')).toBeNull();
    expect(element.textContent?.trim()).toBe('A');
  });
});
