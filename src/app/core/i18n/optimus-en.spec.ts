import { OPTIMUS_EN } from './optimus-en';
import { OPTIMUS_FR } from './optimus-fr';

const keysOf = (value: object): string[] =>
  Object.entries(value)
    .flatMap(([key, entry]) => (entry && typeof entry === 'object' && !Array.isArray(entry) ? keysOf(entry).map((sub) => `${key}.${sub}`) : [key]))
    .sort();

describe('OPTIMUS_EN', () => {
  it('traduit exactement les mêmes textes que la version française', () => {
    expect(keysOf(OPTIMUS_EN)).toEqual(keysOf(OPTIMUS_FR));
  });

  it('commence la semaine le lundi et garde le format britannique', () => {
    expect(OPTIMUS_EN.firstDayOfWeek).toBe(1);
    expect(OPTIMUS_EN.dateFormat).toBe('dd/mm/yy');
  });
});
