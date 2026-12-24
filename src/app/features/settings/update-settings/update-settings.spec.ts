import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { UpdateStatusResponse } from '@contracts';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { UPDATE_NOTIFIED_KEY } from '../../../core/updates/updates.service';
import { UpdateSettings, installErrorMessage } from './update-settings';

function status(overrides: Partial<UpdateStatusResponse> = {}): UpdateStatusResponse {
  return {
    available: true,
    unavailableReason: null,
    currentVersion: '0.8',
    repository: 'proprietaire/depot',
    repositoryDetected: false,
    hasToken: true,
    lastCheckAt: '2026-11-29T10:00:00.000Z',
    lastError: null,
    latest: { tag: 'v0.9', version: '0.9', notes: '### Points forts\n- **Mises à jour** depuis l’interface.', publishedAt: '2026-11-29T09:00:00Z', url: 'https://github.com/r', installable: true },
    updateAvailable: true,
    install: null,
    ...overrides,
  };
}

describe('UpdateSettings', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.setItem(UPDATE_NOTIFIED_KEY, '0.9');
    TestBed.configureTestingModule({ imports: [UpdateSettings], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    localStorage.removeItem(UPDATE_NOTIFIED_KEY);
    http.verify();
  });

  async function render(body: UpdateStatusResponse) {
    const fixture = TestBed.createComponent(UpdateSettings);
    TestBed.tick();
    http.expectOne('api/v1/updates').flush(body);
    // La réponse est traitée dans une promesse : on la laisse se terminer avant de lire la page.
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('présente la nouvelle version, ses notes et le bouton de mise à jour, sans violation AXE', async () => {
    const { element } = await render(status());
    expect(element.textContent).toContain('Version en service : 0.8');
    expect(element.textContent).toContain('Version 0.9 disponible.');
    expect(element.querySelector('app-release-notes strong')?.textContent).toBe('Mises à jour');
    const button = [...element.querySelectorAll('button')].find((b) => b.textContent?.includes('Mettre à jour vers 0.9'));
    expect(button).toBeDefined();
    expect((element.querySelector('#depot-github') as HTMLInputElement).value).toBe('proprietaire/depot');
    expect(element.textContent).toContain('Un jeton est enregistré');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('affiche le dépôt de la version installée au lieu de le demander', async () => {
    const { element } = await render(status({ repositoryDetected: true }));
    expect(element.querySelector('#depot-github')).toBeNull();
    expect(element.textContent).toContain('proprietaire/depot');
    expect(element.querySelector('#jeton-github')).not.toBeNull();
  });

  it('explique pourquoi l’installation n’est pas possible, et cache le bouton', async () => {
    const { element } = await render(status({ available: false, unavailableReason: 'not_production' }));
    expect(element.querySelector('p-message')?.textContent).toContain('en production');
    expect(element.textContent).not.toContain('Versions publiées sur GitHub');
    expect([...element.querySelectorAll('button')].some((b) => b.textContent?.includes('Mettre à jour vers'))).toBe(false);
  });

  describe('installation Docker', () => {
    const docker = (overrides: Partial<UpdateStatusResponse> = {}) =>
      status({ available: false, unavailableReason: 'docker', repositoryDetected: true, hasToken: false, ...overrides });

    it('ne demande ni dépôt ni jeton', async () => {
      const { element } = await render(docker());
      expect(element.querySelector('#jeton-github')).toBeNull();
      expect(element.querySelector('#depot-github')).toBeNull();
      expect(element.textContent).not.toContain('Dépôt GitHub');
    });

    it('n’affiche ni message d’explication ni sous-titre', async () => {
      const { element } = await render(docker({ updateAvailable: false }));
      expect(element.querySelector('p-message')).toBeNull();
      expect(element.textContent).not.toContain('Installation Docker');
      expect(element.textContent).not.toContain('Versions publiées sur GitHub');
    });

    it('annonce seulement qu’une mise à jour est disponible', async () => {
      const { element } = await render(docker());
      const messages = element.querySelectorAll('p-message');
      expect(messages.length).toBe(1);
      expect(messages[0].textContent?.trim()).toBe('Une mise à jour est disponible.');
    });

    it('permet de vérifier les versions sans jeton', async () => {
      const { element } = await render(docker());
      const button = [...element.querySelectorAll('button')].find((b) => b.textContent?.includes('Vérifier maintenant'));
      expect(button?.disabled).toBe(false);
    });

    it('donne la commande de mise à jour au lieu du bouton, sans violation AXE', async () => {
      const { element } = await render(docker());
      expect(element.textContent).toContain('Version 0.9');
      expect(element.querySelector('pre')?.textContent).toBe('docker compose pull && docker compose up -d');
      expect([...element.querySelectorAll('button')].some((b) => b.textContent?.includes('Mettre à jour vers'))).toBe(false);
      expect(element.textContent).not.toContain('archive signée');
      expect(await axeViolations(element)).toEqual([]);
    });
  });

  it('montre un échec d’installation avec la fin du journal', async () => {
    const { element } = await render(
      status({
        updateAvailable: false,
        install: { state: 'failed', version: '0.9', startedAt: '2026-11-29T10:00:00Z', finishedAt: '2026-11-29T10:02:00Z', message: 'Retour automatique.', logTail: ['ÉCHEC : santé'] },
      }),
    );
    expect(element.textContent).toContain('La mise à jour vers la version 0.9 a échoué. Retour automatique.');
    expect(element.querySelector('pre')?.textContent).toBe('ÉCHEC : santé');
  });

  it('dit « à jour » quand rien n’est plus récent', async () => {
    const { element } = await render(status({ updateAvailable: false, latest: { ...status().latest!, tag: 'v0.8', version: '0.8' } }));
    expect(element.textContent).toContain('Vous êtes à jour.');
  });

  it('traduit un mot de passe refusé', () => {
    const refused = new HttpErrorResponse({ status: 403, error: { error: { code: 'INVALID_CURRENT_PASSWORD', message: 'x' } } });
    expect(installErrorMessage(refused)).toBe('Le mot de passe est incorrect.');
  });
});
