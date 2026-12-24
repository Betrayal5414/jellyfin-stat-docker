import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { expectNoFrench, loadEnglish, restoreFrench } from '../../../../testing/i18n';
import { heatmap, reportFilters } from '../../../../testing/report-fixtures';

describe('onglet Habitudes en anglais', () => {
  beforeAll(() => loadEnglish());
  afterAll(() => restoreFrench());

  it('commence la répartition des jours par Monday, sans texte français ni violation AXE', async () => {
    const { ReportHabits, byWeekday } = await import('./report-habits');
    const { axeViolations, provideTestOptimus } = await import('../../../../testing/test-helpers');
    const { OPTIMUS_EN } = await import('../../../core/i18n/optimus-en');
    expect(byWeekday(heatmap.cells).map((day) => day.label)).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);

    localStorage.clear();
    TestBed.configureTestingModule({ imports: [ReportHabits], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus(OPTIMUS_EN)] });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ReportHabits);
    fixture.componentRef.setInput('filters', reportFilters());
    TestBed.tick();
    http.expectOne((r) => r.url === 'api/v1/stats/heatmap').flush(heatmap);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    const days = element.querySelector('[aria-labelledby="titre-jours"]')!;
    expect(days.textContent).toMatch(/Days of the week[\s\S]*Monday[\s\S]*Sunday/);
    expect(days.querySelector('.legend__row:nth-child(6) .legend__percent')?.textContent?.trim()).toBe('67%');
    expect(element.textContent).toContain('Evening (18:00–24:00)');
    expectNoFrench(element);
    expect(await axeViolations(element)).toEqual([]);
    http.verify();
  });
});
