import { TestBed } from '@angular/core/testing';
import { storedSignal } from './stored-signal';

describe('storedSignal', () => {
  const KEY = 'jfs-essai';
  const create = () => TestBed.runInInjectionContext(() => storedSignal(KEY, ['a', 'b'] as const, 'a'));

  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  afterEach(() => vi.restoreAllMocks());

  it('mémorise le choix et le retrouve au chargement suivant', () => {
    const value = create();
    expect(value()).toBe('a');
    value.set('b');
    TestBed.tick();
    expect(localStorage.getItem(KEY)).toBe('b');
    expect(create()()).toBe('b');
  });

  it('ignore une valeur inconnue et fonctionne sans stockage', () => {
    localStorage.setItem(KEY, 'z');
    expect(create()()).toBe('a');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('stockage refusé');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('stockage refusé');
    });
    const value = create();
    value.set('b');
    expect(() => TestBed.tick()).not.toThrow();
    expect(value()).toBe('b');
  });
});
