import { TestBed } from '@angular/core/testing';
import { expectNoFrench, loadEnglish, restoreFrench } from '../../../../testing/i18n';

describe('onglet Apparence en anglais', () => {
  beforeAll(() => loadEnglish());
  afterAll(() => restoreFrench());

  async function render() {
    const { AppearanceSettings } = await import('./appearance-settings');
    const { provideTestOptimus } = await import('../../../../testing/test-helpers');
    const { OPTIMUS_EN } = await import('../../../core/i18n/optimus-en');
    const { ConfirmationService } = await import('@openng/optimus-ui/api');
    TestBed.configureTestingModule({ imports: [AppearanceSettings], providers: [...provideTestOptimus(OPTIMUS_EN), ConfirmationService] });
    const fixture = TestBed.createComponent(AppearanceSettings);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('n’affiche plus aucun texte français, sans violation AXE', async () => {
    const element = await render();
    expect([...element.querySelectorAll('.p-card-title[role="heading"]')].map((title) => title.textContent?.trim())).toEqual(['Interface', 'Preview', 'Charts']);
    // Noms des langues et des thèmes : identiques dans toutes les langues.
    expectNoFrench(element, ['Français', 'Rosé Pine']);
    const { axeViolations } = await import('../../../../testing/test-helpers');
    expect(await axeViolations(element)).toEqual([]);
  });
});
