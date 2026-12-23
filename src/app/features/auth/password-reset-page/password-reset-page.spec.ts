import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { MessageService } from '@openng/optimus-ui/api';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { AuthService } from '../../../core/auth/auth.service';
import { PasswordResetPage, resetErrorMessage } from './password-reset-page';

const apiError = (status: number, code: string, message: string) =>
  new HttpErrorResponse({ status, error: { error: { code, message } } });
const PHRASE = 'abeille élève zèbre acajou wagon yacht adéquat zeste voyage abolir académie zoologie';

describe('page « Mot de passe oublié »', () => {
  let verifyRecoveryPhrase: ReturnType<typeof vi.fn>;
  let resetPassword: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    verifyRecoveryPhrase = vi.fn().mockResolvedValue(undefined);
    resetPassword = vi.fn();
    TestBed.configureTestingModule({
      imports: [PasswordResetPage],
      providers: [provideRouter([]), ...provideTestOptimus(), MessageService, { provide: AuthService, useValue: { verifyRecoveryPhrase, resetPassword } }],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(PasswordResetPage);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  function type(element: HTMLElement, selector: string, value: string): void {
    const input = element.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
  }

  const submit = (element: HTMLElement) => element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

  /** Première étape : la phrase est saisie puis reconnue par le serveur. */
  async function passPhraseStep(fixture: Awaited<ReturnType<typeof render>>['fixture'], element: HTMLElement): Promise<void> {
    type(element, '#phrase-secours', `  ${PHRASE}\n`);
    submit(element);
    await fixture.whenStable();
  }

  function fillPassword(element: HTMLElement, confirmation = 'nouveau-mot-de-passe'): void {
    type(element, '#mot-de-passe-reinitialise', 'nouveau-mot-de-passe');
    type(element, '#mot-de-passe-reinitialise-confirmation', confirmation);
  }

  it('traduit les erreurs', () => {
    expect(resetErrorMessage(apiError(403, 'RECOVERY_PHRASE_INVALID', 'x'))).toContain('Phrase de secours incorrecte.');
    expect(resetErrorMessage(apiError(429, 'TOO_MANY_ATTEMPTS', 'Réessayez dans 15 minute(s).'))).toBe('Réessayez dans 15 minute(s).');
  });

  it('commence par la phrase seule, sans texte d’aide, ni code des journaux, ni commande serveur, sans violation AXE', async () => {
    const { element } = await render();
    expect(element.querySelector('h1')?.textContent).toContain('Mot de passe oublié');
    expect(element.querySelector('label[for="phrase-secours"]')?.textContent).toContain('Phrase de secours');
    expect(element.querySelector('textarea#phrase-secours')).not.toBeNull();
    expect(element.querySelector('#mot-de-passe-reinitialise')).toBeNull();
    expect(element.textContent).not.toContain('quatre premières lettres');
    expect(element.textContent).not.toContain('journaux');
    expect(element.querySelector('code')).toBeNull();
    expect(element.textContent).not.toContain('prod:reset-password');
    expect(element.querySelector('a')?.textContent).toContain('Retour à la connexion');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('refuse une phrase fausse et reste sur la première étape', async () => {
    verifyRecoveryPhrase.mockRejectedValue(apiError(403, 'RECOVERY_PHRASE_INVALID', 'x'));
    const { fixture, element } = await render();
    await passPhraseStep(fixture, element);
    expect(verifyRecoveryPhrase).toHaveBeenCalledWith(PHRASE);
    expect(element.textContent).toContain('Phrase de secours incorrecte.');
    expect(element.querySelector('#mot-de-passe-reinitialise')).toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('une fois la phrase reconnue, demande le nouveau mot de passe et vérifie la confirmation', async () => {
    const { fixture, element } = await render();
    await passPhraseStep(fixture, element);
    expect(element.querySelector('#phrase-secours')).toBeNull();
    expect(element.textContent).toContain('Phrase reconnue');
    expect([...element.querySelectorAll('button')].some((b) => b.textContent?.includes('Saisir une autre phrase'))).toBe(false);
    expect(document.activeElement?.id).toBe('mot-de-passe-reinitialise');
    expect(await axeViolations(element)).toEqual([]);

    fillPassword(element, 'differente');
    submit(element);
    await fixture.whenStable();
    expect(resetPassword).not.toHaveBeenCalled();
    expect(element.textContent).toContain('Saisissez deux fois le même mot de passe.');
  });

  it('change le mot de passe avec la phrase reconnue et ouvre l’application', async () => {
    resetPassword.mockResolvedValue({ user: { id: 'account', name: 'Alice' }, expiresAt: '' });
    const { fixture, element } = await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const add = vi.spyOn(TestBed.inject(MessageService), 'add');
    await passPhraseStep(fixture, element);
    fillPassword(element);
    submit(element);
    await fixture.whenStable();
    expect(resetPassword).toHaveBeenCalledWith({ phrase: PHRASE, newPassword: 'nouveau-mot-de-passe' });
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success', summary: 'Mot de passe modifié' }));
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('revient à la phrase si elle n’est plus valable au moment du changement', async () => {
    resetPassword.mockRejectedValue(apiError(403, 'RECOVERY_PHRASE_INVALID', 'x'));
    const { fixture, element } = await render();
    await passPhraseStep(fixture, element);
    fillPassword(element);
    submit(element);
    await fixture.whenStable();
    expect(element.querySelector('#phrase-secours')).not.toBeNull();
    expect(element.textContent).toContain('Phrase de secours incorrecte.');

  });
});
