import { setActiveLanguage } from './active-language';
import { countLabel, pluralForm } from './plural';

const FR = { one: 'lecture', other: 'lectures' };
const EN = { one: 'play', other: 'plays' };

describe('pluriels', () => {
  afterEach(() => setActiveLanguage('fr'));

  it('accorde en français : zéro et un au singulier', () => {
    expect(countLabel(0, FR)).toBe('0 lecture');
    expect(countLabel(1, FR)).toBe('1 lecture');
    expect(countLabel(2, FR)).toBe('2 lectures');
    expect(countLabel(1234, FR)).toBe('1\u202f234 lectures');
    expect(pluralForm(2, FR)).toBe('lectures');
  });

  it('accorde en anglais : zéro au pluriel, séparateur des milliers anglais', () => {
    setActiveLanguage('en');
    expect(countLabel(0, EN)).toBe('0 plays');
    expect(countLabel(1, EN)).toBe('1 play');
    expect(countLabel(1234, EN)).toBe('1,234 plays');
    expect(pluralForm(1, EN)).toBe('play');
  });
});
