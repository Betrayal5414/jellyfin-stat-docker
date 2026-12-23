import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { PeriodPicker, customRange, presetRange, toLocalDate } from './period-picker';

describe('sélecteur de période', () => {
  it('écrit les dates locales sans passer par UTC', () => {
    expect(toLocalDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(toLocalDate(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31');
  });

  it('calcule les raccourcis, jour en cours compris', () => {
    const today = new Date(2026, 10, 23, 15, 0);
    expect(presetRange('7d', today)).toEqual({ from: '2026-11-17', to: '2026-11-23' });
    expect(presetRange('30d', today)).toEqual({ from: '2026-10-25', to: '2026-11-23' });
    expect(presetRange('12m', today)).toEqual({ from: '2025-12-01', to: '2026-11-23' });
    expect(presetRange('all', today)).toEqual({ from: null, to: null });
    expect(presetRange('24h', new Date('2026-11-23T12:00:00Z'))).toEqual({ from: null, to: null, since: '2026-11-22T12:00:00.000Z' });
    // Changement d'année et de mois.
    expect(presetRange('7d', new Date(2027, 0, 3))).toEqual({ from: '2026-12-28', to: '2027-01-03' });
  });

  it('attend les deux dates du calendrier et les remet dans l’ordre', () => {
    expect(customRange(null)).toBeNull();
    expect(customRange([new Date(2026, 10, 2), null])).toBeNull();
    expect(customRange([new Date(2026, 10, 2), new Date(2026, 10, 9)])).toEqual({ from: '2026-11-02', to: '2026-11-09' });
    expect(customRange([new Date(2026, 10, 9), new Date(2026, 10, 2)])).toEqual({ from: '2026-11-02', to: '2026-11-09' });
  });

  it('propose les 30 derniers jours par défaut, et met la période à jour au choix d’un raccourci', async () => {
    TestBed.configureTestingModule({ imports: [PeriodPicker], providers: provideTestOptimus() });
    const fixture = TestBed.createComponent(PeriodPicker);
    await fixture.whenStable();
    const picker = fixture.componentInstance;
    expect(picker.range()).toEqual(presetRange('30d', new Date()));

    const buttons = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[role="button"]')];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(['24 h', '7 jours', '30 jours', '12 mois', 'Tout', 'Personnalisée']);
    buttons[4]?.click();
    await fixture.whenStable();
    expect(picker.range()).toEqual({ from: null, to: null });
    expect(buttons[4]?.getAttribute('aria-pressed')).toBe('true');
  });

  it('remplace « Personnalisée » par un calendrier sur téléphone, en gardant son nom pour les lecteurs d’écran', async () => {
    TestBed.configureTestingModule({ imports: [PeriodPicker], providers: provideTestOptimus() });
    const fixture = TestBed.createComponent(PeriodPicker);
    await fixture.whenStable();
    const custom = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[role="button"]')].at(-1)!;
    expect(custom.querySelector('i.ti-calendar')?.getAttribute('aria-hidden')).toBe('true');
    expect(custom.querySelector('span.max-sm\\:sr-only')?.textContent).toBe('Personnalisée');
  });

  it('ne présente aucune violation AXE, raccourcis seuls ou avec le choix des dates', async () => {
    TestBed.configureTestingModule({ imports: [PeriodPicker], providers: provideTestOptimus() });
    const fixture = TestBed.createComponent(PeriodPicker);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(await axeViolations(element)).toEqual([]);
    [...element.querySelectorAll<HTMLElement>('[role="button"]')].find((button) => button.textContent?.trim() === 'Personnalisée')?.click();
    await fixture.whenStable();
    expect(element.querySelector('p-datepicker input')).not.toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('affiche le raccourci par défaut de la page quand rien n’est mémorisé', async () => {
    localStorage.removeItem('test-periode');
    TestBed.configureTestingModule({ imports: [PeriodPicker], providers: provideTestOptimus() });
    const fixture = TestBed.createComponent(PeriodPicker);
    fixture.componentRef.setInput('storageKey', 'test-periode');
    fixture.componentRef.setInput('defaultPreset', 'all');
    await fixture.whenStable();
    const pressed = (fixture.nativeElement as HTMLElement).querySelector('[role="button"][aria-pressed="true"]');
    expect(pressed?.textContent?.trim()).toBe('Tout');
  });
});
