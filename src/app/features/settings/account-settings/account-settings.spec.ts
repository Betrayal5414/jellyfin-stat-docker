import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MessageService } from '@openng/optimus-ui/api';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { apiUrl } from '../../../core/api/api';
import { AuthService } from '../../../core/auth/auth.service';
import { AccountSettings, passwordErrorMessage } from './account-settings';

const apiError = (status: number, code: string, message: string) =>
  new HttpErrorResponse({ status, error: { error: { code, message } } });

describe('onglet Compte', () => {
  let changePassword: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    changePassword = vi.fn();
    TestBed.configureTestingModule({
      imports: [AccountSettings],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        ...provideTestOptimus(),
        { provide: AuthService, useValue: { user: signal({ id: 'account', name: 'Alice' }), changePassword } },
      ],
    });
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  async function render() {
    const fixture = TestBed.createComponent(AccountSettings);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne(apiUrl('auth/recovery-phrase'))
      .flush({ configured: true, createdAt: '2026-11-28T10:00:00.000Z' });
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  function type(element: HTMLElement, selector: string, value: string): void {
    const input = element.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
  }

  function fill(element: HTMLElement, confirmation = 'nouveau-mot-de-passe'): void {
    type(element, '#mot-de-passe-actuel', 'ancien-mot-de-passe');
    type(element, '#mot-de-passe-modifie', 'nouveau-mot-de-passe');
    type(element, '#mot-de-passe-modifie-confirmation', confirmation);
  }

  const submit = (element: HTMLElement) =>
    element.querySelector<HTMLButtonElement>('form[aria-labelledby="titre-mot-de-passe"] button[type="submit"]')!.click();

  it('présente le compte et sa phrase de secours, sans violation AXE', async () => {
    const { element } = await render();
    expect(element.textContent).toContain('Alice');
    expect(element.textContent).toContain('Créée le 28/11/2026');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('vérifie la confirmation avant d’appeler le serveur', async () => {
    const { fixture, element } = await render();
    fill(element, 'differente');
    submit(element);
    await fixture.whenStable();
    expect(changePassword).not.toHaveBeenCalled();
    expect(element.textContent).toContain('Saisissez deux fois le même mot de passe.');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('change le mot de passe, vide le formulaire et le confirme', async () => {
    changePassword.mockResolvedValue(undefined);
    const add = vi.spyOn(TestBed.inject(MessageService), 'add');
    const { fixture, element } = await render();
    fill(element);
    submit(element);
    await fixture.whenStable();
    expect(changePassword).toHaveBeenCalledWith({ currentPassword: 'ancien-mot-de-passe', newPassword: 'nouveau-mot-de-passe' });
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success', summary: 'Mot de passe modifié' }));
    expect(element.querySelector<HTMLInputElement>('#mot-de-passe-actuel')?.value).toBe('');
    expect(element.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  it('signale un mot de passe actuel incorrect', async () => {
    expect(passwordErrorMessage(apiError(403, 'INVALID_CURRENT_PASSWORD', 'x'))).toBe('Le mot de passe actuel est incorrect.');
    changePassword.mockRejectedValue(apiError(403, 'INVALID_CURRENT_PASSWORD', 'x'));
    const { fixture, element } = await render();
    fill(element);
    submit(element);
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Le mot de passe actuel est incorrect.');
  });
});
