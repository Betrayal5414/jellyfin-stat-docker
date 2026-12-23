import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { AuthService } from '../../../core/auth/auth.service';
import { LoginPage, loginErrorMessage } from './login-page';

const apiError = (status: number, code: string, message: string) =>
  new HttpErrorResponse({ status, error: { error: { code, message } } });

describe('page de connexion', () => {
  let login: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    login = vi.fn();
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [provideRouter([]), ...provideTestOptimus(), { provide: AuthService, useValue: { login } }],
    });
  });

  async function render(retour?: string) {
    const fixture = TestBed.createComponent(LoginPage);
    if (retour) fixture.componentRef.setInput('retour', retour);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  function type(element: HTMLElement, selector: string, value: string): void {
    const input = element.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
  }

  it('traduit les erreurs de connexion en messages clairs', () => {
    expect(loginErrorMessage(apiError(401, 'INVALID_CREDENTIALS', 'x'))).toBe('Identifiant ou mot de passe incorrect.');
    expect(loginErrorMessage(apiError(409, 'SETUP_REQUIRED', 'Suivez l’assistant.'))).toBe('Suivez l’assistant.');
    expect(loginErrorMessage(apiError(429, 'TOO_MANY_ATTEMPTS', 'Réessayez dans 15 minute(s).'))).toBe('Réessayez dans 15 minute(s).');
    expect(loginErrorMessage(new HttpErrorResponse({ status: 0 }))).toContain('Le serveur ne répond pas');
  });

  it('a des champs étiquetés et ne présente aucune violation AXE', async () => {
    const { element } = await render();
    expect(element.querySelector('label[for="identifiant"]')?.textContent).toContain('Identifiant');
    expect(element.querySelector('#identifiant')?.getAttribute('autocomplete')).toBe('username');
    expect(element.querySelector('#mot-de-passe')?.getAttribute('type')).toBe('password');
    expect(element.querySelector('h1')?.textContent).toContain('Jellyfin Stat');
    expect(element.querySelector('a[href="/mot-de-passe-oublie"]')?.textContent).toContain('Mot de passe oublié ?');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('annonce la restauration de la base, sans violation AXE (et ignore une date invalide)', async () => {
    const fixture = TestBed.createComponent(LoginPage);
    fixture.componentRef.setInput('restauree', '2026-11-24T02:00:00.000Z');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    // 02:00 UTC : même jour à Paris comme en UTC (GitHub Actions).
    expect(element.textContent).toContain('Base restaurée à partir de la sauvegarde du 24/11/2026 à ');
    expect(element.textContent).toContain('Reconnectez-vous avec le mot de passe de cette date.');
    expect(await axeViolations(element)).toEqual([]);
    fixture.componentRef.setInput('restauree', 'pas-une-date');
    await fixture.whenStable();
    expect(element.textContent).not.toContain('Base restaurée');
  });

  it('n’affiche aucun champ en erreur à l’ouverture de la page', async () => {
    const { element } = await render();
    expect(element.querySelector('.p-invalid')).toBeNull();
    expect(element.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  it('signale un champ quitté vide, et lui seul', async () => {
    const { fixture, element } = await render();
    element.querySelector('#identifiant')!.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(element.querySelector('#identifiant')?.classList.contains('p-invalid')).toBe(true);
    expect(element.querySelector('#mot-de-passe')?.classList.contains('p-invalid')).toBe(false);
    expect(element.textContent).toContain('Saisissez votre identifiant.');
  });

  it('signale les champs vides sans appeler le serveur', async () => {
    const { fixture, element } = await render();
    element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await fixture.whenStable();
    expect(login).not.toHaveBeenCalled();
    expect(element.textContent).toContain('Saisissez votre identifiant.');
    expect(element.querySelector('#identifiant')?.getAttribute('aria-invalid')).toBe('true');
    expect(element.querySelector('#identifiant')?.getAttribute('aria-describedby')).toBe('identifiant-erreur');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('se connecte puis revient à la page demandée', async () => {
    login.mockResolvedValue({ id: 'account', name: 'secours' });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const { fixture, element } = await render('/historique');
    type(element, '#identifiant', '  secours ');
    type(element, '#mot-de-passe', 'mot-de-passe-long');
    element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await fixture.whenStable();
    expect(login).toHaveBeenCalledWith({ username: 'secours', password: 'mot-de-passe-long' });
    expect(navigate).toHaveBeenCalledWith('/historique');
  });

  it('affiche le refus du serveur dans une alerte', async () => {
    login.mockRejectedValue(apiError(401, 'INVALID_CREDENTIALS', 'Identifiant ou mot de passe incorrect.'));
    const { fixture, element } = await render();
    type(element, '#identifiant', 'admin');
    type(element, '#mot-de-passe', 'mauvais');
    element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Identifiant ou mot de passe incorrect.');
    expect(await axeViolations(element)).toEqual([]);
  });
});
