import { TestBed } from '@angular/core/testing';
import { stubPhone } from '../../../testing/test-helpers';
import { phoneLayout, stackedLayout } from './media-query';

describe('phoneLayout', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('suit la largeur de l’écran', () => {
    const resize = stubPhone(true);
    const phone = TestBed.runInInjectionContext(() => phoneLayout());
    expect(phone()).toBe(true);
    resize(false);
    expect(phone()).toBe(false);
  });

  it('distingue le téléphone de la tablette', () => {
    // Tablette : moins de 64rem, mais pas moins de 40rem.
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('64rem'), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    TestBed.runInInjectionContext(() => {
      expect(phoneLayout()()).toBe(false);
      expect(stackedLayout()()).toBe(true);
    });
  });

  it('répond « ordinateur » si le navigateur ne sait pas répondre', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(TestBed.runInInjectionContext(() => phoneLayout())()).toBe(false);
  });
});
