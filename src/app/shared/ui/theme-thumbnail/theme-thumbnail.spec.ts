import { TestBed } from '@angular/core/testing';
import { paletteColor } from '../../../core/theme/palettes';
import { ThemeThumbnail } from './theme-thumbnail';

describe('ThemeThumbnail', () => {
  beforeEach(() => localStorage.clear());

  function render(themeId: string, dark: boolean) {
    const fixture = TestBed.createComponent(ThemeThumbnail);
    fixture.componentRef.setInput('themeId', themeId);
    fixture.componentRef.setInput('dark', dark);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const rgb = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
    return `rgb(${r}, ${g}, ${b})`;
  };

  it('écrit « Aa » dans l’accent du thème, sur son fond, caché aux lecteurs d’écran', () => {
    const dark = render('forest', true);
    expect(dark.getAttribute('aria-hidden')).toBe('true');
    const chip = dark.querySelector<HTMLElement>('.chip')!;
    expect(chip.textContent).toBe('Aa');
    expect(chip.style.background).toBe(rgb(paletteColor('zinc', '900')));
    expect(chip.style.color).toBe(rgb(paletteColor('emerald', '400')));
    const light = render('forest', false).querySelector<HTMLElement>('.chip')!;
    expect(light.style.color).toBe(rgb(paletteColor('emerald', '500')));
    expect(light.style.borderColor).toBe(rgb(paletteColor('zinc', '400')));
  });

  it('prend le fond et l’accent d’un thème d’éditeur', () => {
    const chip = render('dracula', true).querySelector<HTMLElement>('.chip')!;
    expect(chip.style.background).toBe(rgb('#282a36'));
    expect(chip.style.color).toBe(rgb('#bd93f9'));
  });
});
