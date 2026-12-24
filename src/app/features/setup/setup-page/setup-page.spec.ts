import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { SetupStatusResponse } from '@contracts';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { SetupState } from '../../../core/setup/setup-state';
import { SetupPage } from './setup-page';

describe('assistant de premier lancement', () => {
  let status: ReturnType<typeof signal<SetupStatusResponse | null>>;
  let reload: ReturnType<typeof vi.fn>;
  let recoveryPhrase: ReturnType<typeof signal<string[] | null>>;

  beforeEach(() => {
    status = signal<SetupStatusResponse | null>({ accountCreated: false, jellyfinConfigured: false, jellyfinRequired: true, historyImportPending: false });
    reload = vi.fn().mockResolvedValue(null);
    recoveryPhrase = signal<string[] | null>(null);
    TestBed.configureTestingModule({
      imports: [SetupPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        ...provideTestOptimus(),
        { provide: SetupState, useValue: { status, reload, recoveryPhrase, createAccount: vi.fn(), markJellyfinConfigured: vi.fn() } },
      ],
    });
  });

  afterEach(() => {
    const http = TestBed.inject(HttpTestingController);
    // À l'étape Import, la boîte d'import Jellystat cherche un import à reprendre : aucun.
    for (const request of http.match('api/v1/imports')) request.flush({ items: [], current: null });
    http.verify();
  });

  async function render() {
    const fixture = TestBed.createComponent(SetupPage);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  const activeStep = (element: HTMLElement) => element.querySelector('[aria-current="step"]')?.textContent?.trim();

  it('commence par la création du compte, sans violation AXE', async () => {
    const { element } = await render();
    expect(element.querySelector('h1')?.textContent).toContain('Bienvenue dans Jellyfin Stat');
    expect(activeStep(element)).toContain('Compte');
    expect(element.querySelector('app-setup-account-form')).not.toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  const skipButton = (element: HTMLElement) =>
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Passer cette étape'));

  it('montre la phrase de secours après la création du compte, puis passe à Jellyfin', async () => {
    const { fixture, element } = await render();
    status.set({ accountCreated: true, jellyfinConfigured: false, jellyfinRequired: true, historyImportPending: false });
    recoveryPhrase.set(['abeille', 'élève', 'zèbre', 'acajou', 'wagon', 'yacht', 'adéquat', 'zeste', 'voyage', 'abolir', 'académie', 'zoologie']);
    await fixture.whenStable();
    expect(activeStep(element)).toContain('Phrase de secours');
    expect(element.textContent).toContain('zoologie');
    expect(await axeViolations(element)).toEqual([]);

    element.querySelector<HTMLInputElement>('#phrase-notee')!.click();
    await fixture.whenStable();
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Continuer'))!.click();
    await fixture.whenStable();
    expect(recoveryPhrase()).toBeNull();
    expect(activeStep(element)).toContain('Jellyfin');
  });

  it('passe à l’étape Jellyfin une fois le compte créé (obligatoire hors mode démo)', async () => {
    const { fixture, element } = await render();
    status.set({ accountCreated: true, jellyfinConfigured: false, jellyfinRequired: true, historyImportPending: false });
    await fixture.whenStable();
    expect(activeStep(element)).toContain('Jellyfin');
    expect(element.querySelector('app-setup-jellyfin-form')).not.toBeNull();
    expect(skipButton(element)).toBeUndefined();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('ouvre l’application à la fin de l’assistant (étape passée en mode démo)', async () => {
    status.set({ accountCreated: true, jellyfinConfigured: false, jellyfinRequired: false, historyImportPending: false });
    const { fixture, element } = await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    skipButton(element)!.click();
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('propose ensuite de reprendre l’historique d’un autre serveur, sans violation AXE', async () => {
    status.set({ accountCreated: true, jellyfinConfigured: true, jellyfinRequired: true, historyImportPending: true });
    const { element } = await render();
    expect(activeStep(element)).toContain('Import');
    expect(element.querySelector('app-setup-history-import')).not.toBeNull();
    expect(element.textContent).toContain('Reprendre un historique ?');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('propose la reprise après l’étape Jellyfin passée en mode démo', async () => {
    status.set({ accountCreated: true, jellyfinConfigured: false, jellyfinRequired: false, historyImportPending: true });
    const { fixture, element } = await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    skipButton(element)!.click();
    await fixture.whenStable();
    expect(navigate).not.toHaveBeenCalled();
    expect(activeStep(element)).toContain('Import');
  });

  it('propose de réessayer quand le serveur ne répond pas', async () => {
    status.set(null);
    const { fixture, element } = await render();
    expect(element.textContent).toContain('Le serveur ne répond pas');
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Réessayer'))!.click();
    await fixture.whenStable();
    expect(reload).toHaveBeenCalled();
    expect(await axeViolations(element)).toEqual([]);
  });
});
