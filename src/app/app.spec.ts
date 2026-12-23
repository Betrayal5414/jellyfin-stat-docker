import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTestOptimus } from '../testing/test-helpers';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), ...provideTestOptimus()],
    }).compileComponents();
  });

  it('contient le point de rendu du routeur et la zone des notifications', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('router-outlet')).not.toBeNull();
    expect(element.querySelector('p-toast')).not.toBeNull();
  });

  it('sur téléphone, les notifications ont la même marge des deux côtés', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const rule = [...document.head.querySelectorAll('style')].map((style) => style.textContent ?? '').find((css) => css.includes('max-width: 639.98px') && css.includes('.p-toast['));
    expect(rule).toContain('width:auto !important');
    expect(rule).toContain('left:1rem !important');
    expect(rule).toContain('right:1rem !important');
  });

  it('applique le thème au démarrage', async () => {
    document.documentElement.classList.remove('app-dark');
    localStorage.clear();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect(document.documentElement.classList.contains('app-dark')).toBe(true);
  });
});
