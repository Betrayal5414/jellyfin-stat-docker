import { TestBed } from '@angular/core/testing';
import { playbackSession } from '../../../../testing/history-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { SessionTags, sessionTags } from './session-tags';

describe('étiquettes d’une session', () => {
  const labels = (overrides: Parameters<typeof playbackSession>[0]) => sessionTags(playbackSession(overrides)).map((tag) => tag.label);

  it('n’affiche rien pour une lecture terminée et comptée', () => {
    expect(labels({})).toEqual([]);
  });

  it('signale les lectures en cours, courtes, estimées, interrompues ou incomplètes', () => {
    expect(labels({ state: 'active', counted: null })).toEqual(['En cours']);
    expect(labels({ state: 'paused', counted: null })).toEqual(['En pause']);
    expect(labels({ counted: false })).toEqual(['Courte']);
    expect(labels({ isEstimated: true, source: 'jellystat_import' })).toEqual(['Estimée']);
    expect(labels({ state: 'interrupted', hasGap: true })).toEqual(['Interrompue', 'Incomplète']);
    // Non rattachée (utilisateur exclu…) : pas « courte ».
    expect(labels({ counted: null })).toEqual([]);
  });

  it('signale en premier une lecture masquée', () => {
    expect(labels({ hiddenAt: '2026-11-24T10:00:00.000Z', counted: null, isEstimated: true })).toEqual(['Masquée', 'Estimée']);
  });

  it('s’affiche sans violation AXE', async () => {
    TestBed.configureTestingModule({ imports: [SessionTags], providers: provideTestOptimus() });
    const fixture = TestBed.createComponent(SessionTags);
    fixture.componentRef.setInput('session', playbackSession({ counted: false, isEstimated: true }));
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('Courte');
    expect(await axeViolations(element)).toEqual([]);
  });
});
