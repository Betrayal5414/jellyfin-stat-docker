import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import localeEnGb from '@angular/common/locales/en-GB';
import { LOCALE_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { SetupStatusResponse } from '@contracts';
import { SetupState } from '../../../core/setup/setup-state';
import { expectNoFrench, loadEnglish, restoreFrench } from '../../../../testing/i18n';

describe('assistant de premier lancement en anglais', () => {
  beforeAll(() => {
    registerLocaleData(localeEnGb);
    loadEnglish();
  });
  afterAll(() => restoreFrench());

  it('présente l’étape Compte en anglais, sans violation AXE', async () => {
    const { SetupPage } = await import('./setup-page');
    const { axeViolations, provideTestOptimus } = await import('../../../../testing/test-helpers');
    const { OPTIMUS_EN } = await import('../../../core/i18n/optimus-en');
    const status = signal<SetupStatusResponse | null>({ accountCreated: false, jellyfinConfigured: false, jellyfinRequired: true, historyImportPending: false });
    TestBed.configureTestingModule({
      imports: [SetupPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOCALE_ID, useValue: 'en-GB' },
        ...provideTestOptimus(OPTIMUS_EN),
        { provide: SetupState, useValue: { status, reload: vi.fn(), recoveryPhrase: signal(null), createAccount: vi.fn(), markJellyfinConfigured: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(SetupPage);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('h1')?.textContent).toContain('Welcome to Jellyfin Stat');
    expect(element.querySelector('[aria-current="step"]')?.textContent?.trim()).toContain('Account');
    const text = element.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Recovery passphrase');
    expect(text).toContain('Create the account');
    expectNoFrench(element);
    expect(await axeViolations(element)).toEqual([]);
    TestBed.inject(HttpTestingController).verify();
  }, 20000);
});
