import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { heatmap, reportFilters } from '../../../../testing/report-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { ReportHabits, byMoment, byWeekday } from './report-habits';

describe('onglet Habitudes', () => {
  it('répartit les cases par jour de la semaine et par moment de la journée, sans rien perdre', () => {
    const days = byWeekday(heatmap.cells);
    expect(days.map((day) => [day.label, day.value / 3_600_000])).toEqual([
      ['Lundi', 1], ['Mardi', 0], ['Mercredi', 0], ['Jeudi', 0], ['Vendredi', 0], ['Samedi', 2], ['Dimanche', 0],
    ]);
    const moments = byMoment(heatmap.cells);
    expect(moments.map((moment) => moment.value / 3_600_000)).toEqual([0, 1, 0, 2]);
    expect(moments[3]?.detail).toBe('2 visionnages · 2 h 00');
    // En nombre, l'ordre reste celui des jours (pas de tri par valeur).
    expect(byWeekday(heatmap.cells, 'count').map((day) => [day.label, day.value])).toEqual([
      ['Lundi', 1], ['Mardi', 0], ['Mercredi', 0], ['Jeudi', 0], ['Vendredi', 0], ['Samedi', 2], ['Dimanche', 0],
    ]);
  });

  it('affiche la carte de chaleur et les deux répartitions avec les filtres, sans violation AXE', async () => {
    TestBed.configureTestingModule({ imports: [ReportHabits], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ReportHabits);
    fixture.componentRef.setInput('filters', reportFilters({ userId: 'u1' }));
    TestBed.tick();
    const request = http.expectOne((r) => r.url === 'api/v1/stats/heatmap');
    expect(request.request.params.get('userId')).toBe('u1');
    request.flush(heatmap);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelectorAll('app-heatmap table.heatmap tbody tr')).toHaveLength(7);
    expect(element.textContent).toContain('Soirée (18 h – 24 h)');
    // Barres empilées, en part du temps par défaut : samedi 2 h sur 3 h.
    expect(element.querySelectorAll('p-metergroup')).toHaveLength(2);
    expect(element.textContent).toContain('% du temps de visionnage');
    expect(element.querySelector('[aria-labelledby="titre-jours"] .legend__row:nth-child(6) .legend__percent')?.textContent?.trim()).toBe('67 %');
    expect(await axeViolations(element)).toEqual([]);
    http.verify();
  });
});
