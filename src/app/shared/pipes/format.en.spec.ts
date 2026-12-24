import { loadEnglish, restoreFrench } from '../../../testing/i18n';

describe('formats en anglais', () => {
  beforeAll(() => loadEnglish());
  afterAll(() => restoreFrench());

  it('écrit les nombres à l’anglaise', async () => {
    const { formatCount } = await import('./format');
    expect(formatCount(12345)).toBe('12,345');
  });
});
