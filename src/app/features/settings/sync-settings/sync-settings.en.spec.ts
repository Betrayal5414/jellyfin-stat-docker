import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import localeEnGb from '@angular/common/locales/en-GB';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { syncRuns, syncStatus } from '../../../../testing/settings-fixtures';
import { expectNoFrench, loadEnglish, restoreFrench } from '../../../../testing/i18n';

describe('onglet Synchronisation en anglais', () => {
  beforeAll(() => {
    registerLocaleData(localeEnGb);
    loadEnglish();
  });
  afterAll(() => restoreFrench());

  it('présente les tâches et le journal en anglais, sans violation AXE', async () => {
    const { SyncSettings } = await import('./sync-settings');
    const { axeViolations, provideTestOptimus } = await import('../../../../testing/test-helpers');
    const { OPTIMUS_EN } = await import('../../../core/i18n/optimus-en');
    TestBed.configureTestingModule({
      imports: [SyncSettings],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: LOCALE_ID, useValue: 'en-GB' }, ...provideTestOptimus(OPTIMUS_EN)],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(SyncSettings);
    const answer = async () => {
      for (let round = 0; round < 2; round += 1) {
        TestBed.tick();
        for (const request of http.match('api/v1/sync/status')) request.flush(syncStatus);
        for (const request of http.match((r) => r.url === 'api/v1/sync/runs')) request.flush(syncRuns);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      await fixture.whenStable();
    };
    await answer();
    const element = fixture.nativeElement as HTMLElement;

    expect([...element.querySelectorAll('.job__title')].map((title) => title.textContent?.trim())).toEqual([
      'Catalogue: new and changed items',
      'Statistics rebuild',
    ]);
    expect(element.querySelector('.job__icon')?.getAttribute('aria-label')).toBe('Last run: succeeded');
    expect(element.querySelector('.p-card-title')?.textContent).toContain('2 active of 2');
    expectNoFrench(element);
    expect(await axeViolations(element)).toEqual([]);

    element.querySelector<HTMLButtonElement>('.journal button')!.click();
    await answer();
    const dialog = document.querySelector<HTMLElement>('.p-dialog')!;
    expect(dialog.textContent).toContain('Run log');
    expect(dialog.querySelector('tbody tr')?.textContent).toContain('Succeeded');
    expectNoFrench(dialog);
    expect(await axeViolations(dialog)).toEqual([]);
    http.verify();
  }, 20000);
});
