import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { SetupState } from '../../../core/setup/setup-state';
import { SetupAccountForm, accountErrorMessage } from './setup-account-form';

const apiError = (status: number, code: string, message: string) =>
  new HttpErrorResponse({ status, error: { error: { code, message } } });

describe('assistant : création du compte', () => {
  let createAccount: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    createAccount = vi.fn();
    TestBed.configureTestingModule({
      imports: [SetupAccountForm],
      providers: [...provideTestOptimus(), { provide: SetupState, useValue: { createAccount } }],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(SetupAccountForm);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  function type(element: HTMLElement, selector: string, value: string): void {
    const input = element.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
  }

  function fill(element: HTMLElement, values: { code?: string; name?: string; password?: string; confirmation?: string } = {}): void {
    type(element, '#code-configuration', values.code ?? 'ABCD-EFGH-JKLM');
    type(element, '#nom-compte', values.name ?? 'Alice');
    type(element, '#mot-de-passe-nouveau', values.password ?? 'mot-de-passe-long');
    type(element, '#mot-de-passe-confirmation', values.confirmation ?? values.password ?? 'mot-de-passe-long');
  }

  const submit = (element: HTMLElement) => element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

  it('traduit les refus du serveur en messages clairs', () => {
    expect(accountErrorMessage(apiError(403, 'SETUP_CODE_INVALID', 'x'))).toContain('Code de configuration incorrect');
    expect(accountErrorMessage(apiError(409, 'SETUP_ALREADY_DONE', 'x'))).toContain('Le compte existe déjà');
    expect(accountErrorMessage(apiError(429, 'TOO_MANY_ATTEMPTS', 'Réessayez dans 15 minute(s).'))).toBe('Réessayez dans 15 minute(s).');
  });

  it('présente des champs étiquetés, sans erreur à l’ouverture ni violation AXE', async () => {
    const { element } = await render();
    expect(element.querySelector('label[for="code-configuration"]')?.textContent).toContain('Code de configuration');
    expect(element.querySelector('#mot-de-passe-nouveau')?.getAttribute('autocomplete')).toBe('new-password');
    expect(element.querySelector('[aria-invalid="true"]')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('refuse un mot de passe trop court ou une confirmation différente, sans appeler le serveur', async () => {
    const { fixture, element } = await render();
    fill(element, { password: 'court', confirmation: 'autre' });
    submit(element);
    await fixture.whenStable();
    expect(createAccount).not.toHaveBeenCalled();
    expect(element.textContent).toContain('Le mot de passe compte au moins 12 caractères.');
    expect(element.textContent).toContain('Saisissez deux fois le même mot de passe.');
    expect(element.querySelector('#mot-de-passe-confirmation')?.getAttribute('aria-describedby')).toBe('mot-de-passe-confirmation-erreur');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('crée le compte puis le signale', async () => {
    createAccount.mockResolvedValue(undefined);
    const { fixture, element } = await render();
    const created = vi.fn();
    fixture.componentInstance.created.subscribe(created);
    fill(element, { code: ' abcd-efgh-jklm ', name: '  Alice ' });
    submit(element);
    await fixture.whenStable();
    expect(createAccount).toHaveBeenCalledWith({ setupCode: 'abcd-efgh-jklm', username: 'Alice', password: 'mot-de-passe-long' });
    expect(created).toHaveBeenCalled();
  });

  it('affiche le refus du serveur dans une alerte', async () => {
    createAccount.mockRejectedValue(apiError(403, 'SETUP_CODE_INVALID', 'x'));
    const { fixture, element } = await render();
    fill(element);
    submit(element);
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Code de configuration incorrect');
    expect(await axeViolations(element)).toEqual([]);
  });
});
