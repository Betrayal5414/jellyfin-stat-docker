import { TestBed } from '@angular/core/testing';
import { setActiveLanguage } from './active-language';
import { LanguageService, PAGE_RELOAD } from './language.service';

describe('LanguageService', () => {
  const reload = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    reload.mockReset();
    TestBed.configureTestingModule({ providers: [{ provide: PAGE_RELOAD, useValue: reload }] });
  });
  afterEach(() => setActiveLanguage('fr'));

  it('propose chaque langue sous son propre nom et connaît la langue en cours', () => {
    const service = TestBed.inject(LanguageService);
    expect(service.options).toEqual([
      { value: 'fr', label: 'Français' },
      { value: 'en', label: 'English' },
    ]);
    expect(service.current).toBe('fr');
  });

  it('mémorise la nouvelle langue et recharge la page', () => {
    TestBed.inject(LanguageService).change('en');
    expect(localStorage.getItem('jfs-language')).toBe('en');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('ne recharge pas pour la langue déjà affichée', () => {
    TestBed.inject(LanguageService).change('fr');
    expect(reload).not.toHaveBeenCalled();
  });
});
