import { TestBed } from '@angular/core/testing';
import { importReport } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { ImportReport, reportSummary } from './import-report';

describe('récapitulatif d’un import', () => {
  const normalize = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ');

  it('présente les lignes lues, les compteurs par table et les anomalies, sans violation AXE', async () => {
    TestBed.configureTestingModule({ imports: [ImportReport], providers: provideTestOptimus() });
    const fixture = TestBed.createComponent(ImportReport);
    fixture.componentRef.setInput('report', importReport({ file: { name: 'x.jsonl', sha256: 'a'.repeat(64), previousApplies: 1 } }));
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(normalize(element.textContent)).toContain('15 875 lignes lues, 0 illisible(s) · durée 42 s');
    expect(element.textContent).toContain('déjà importé 1 fois');
    expect(element.querySelector('thead')?.textContent).toContain('À importer');
    const plays = [...element.querySelectorAll('tbody tr')].find((row) => row.textContent?.includes('Lectures'));
    expect([...(plays?.querySelectorAll('td') ?? [])].map((cell) => normalize(cell.textContent))).toEqual(['4 294', '4 290', '0', '0', '0', '0', '4']);
    expect(element.textContent).toContain('EPISODE_LISTED_TWICE');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('résume un rapport en une ligne', () => {
    expect(reportSummary(null)).toBe('—');
    expect(normalize(reportSummary(importReport()))).toBe('4 290 lectures à importer sur 4 294 · 6 anomalies');
    expect(normalize(reportSummary(importReport({ mode: 'apply', issuesByCode: {} })))).toBe('4 290 lectures importées sur 4 294 · aucune anomalie');
  });

  it('sur téléphone, une liste sans les compteurs à zéro, sans violation AXE', async () => {
    stubPhone(true);
    try {
      TestBed.configureTestingModule({ imports: [ImportReport], providers: provideTestOptimus() });
      const fixture = TestBed.createComponent(ImportReport);
      fixture.componentRef.setInput('report', importReport());
      await fixture.whenStable();
      const element = fixture.nativeElement as HTMLElement;
      expect(element.querySelector('p-table')).toBeNull();
      const [users, plays] = [...element.querySelectorAll('ul[aria-label] > li')].map((line) => normalize(line.textContent));
      expect(users).toContain('Utilisateurs');
      expect(users).toContain('15 à importer');
      expect(users).not.toContain('sur');
      expect(plays).toContain('4 290 à importer sur 4 294');
      expect(plays).toContain('Déjà suivies en direct');
      expect(plays).not.toContain('Doublons');
      expect(await axeViolations(element)).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
