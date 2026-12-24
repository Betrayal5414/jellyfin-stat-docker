import { loadEnglish, restoreFrench } from '../../../../testing/i18n';

describe('paramètres statistiques en anglais : détail des modifications', () => {
  beforeAll(() => loadEnglish());
  afterAll(() => restoreFrench());

  it('écrit chaque changement en anglais, unités comprises', async () => {
    const { fieldChange } = await import('./stats-settings');
    expect(fieldChange('resumeMaxDays', 30, 60)).toBe('Maximum delay: 30 d → 60 d');
    expect(fieldChange('watchDate', 'start', 'end')).toBe('Watch date: start → end');
  }, 20000);
});
