import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import type { RecoveryPhraseStatus } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { AuthService } from '../../../core/auth/auth.service';
import { RecoveryPhraseSettings, regenerateErrorMessage } from './recovery-phrase-settings';

const apiError = (status: number, code: string, message: string) =>
  new HttpErrorResponse({ status, error: { error: { code, message } } });
const WORDS = ['abeille', 'élève', 'zèbre', 'acajou', 'wagon', 'yacht', 'adéquat', 'zeste', 'voyage', 'abolir', 'académie', 'zoologie'];

describe('phrase de secours (Paramètres → Compte)', () => {
  let regenerateRecoveryPhrase: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    regenerateRecoveryPhrase = vi.fn();
    TestBed.configureTestingModule({
      imports: [RecoveryPhraseSettings],
      providers: [...provideTestOptimus(), MessageService, { provide: AuthService, useValue: { regenerateRecoveryPhrase } }],
    });
  });

  async function render(status: RecoveryPhraseStatus | undefined) {
    const fixture = TestBed.createComponent(RecoveryPhraseSettings);
    fixture.componentRef.setInput('status', status);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  function typePassword(element: HTMLElement, value: string): void {
    const input = element.querySelector<HTMLInputElement>('#mot-de-passe-phrase')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
  }

  const submit = (element: HTMLElement) => element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
  const configured: RecoveryPhraseStatus = { configured: true, createdAt: '2026-12-01T10:00:00.000Z' };

  it('indique la date de la phrase en étiquette, sans violation AXE', async () => {
    const { element } = await render(configured);
    expect(element.querySelector('.p-card-title')?.textContent).toContain('Créée le 01/12/2026');
    expect(element.textContent).not.toContain('Aucune phrase de secours');
    expect(element.querySelector('button[type="submit"]')?.textContent).toContain('Générer une nouvelle phrase');
    expect(element.textContent).not.toContain('journaux');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('alerte sans phrase (codes supprimés par la mise à jour)', async () => {
    const { element } = await render({ configured: false, createdAt: null });
    expect(element.querySelector('.p-card-title')?.textContent).toContain('Aucune phrase');
    expect(element.textContent).toContain('Aucune phrase de secours : générez-en une');
    expect(element.querySelector('button[type="submit"]')?.textContent).toContain('Générer la phrase');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('tire une nouvelle phrase avec le mot de passe actuel et la montre une fois', async () => {
    regenerateRecoveryPhrase.mockResolvedValue({ words: WORDS, createdAt: '2026-12-01T10:00:00.000Z' });
    const { fixture, element } = await render(configured);
    const regenerated = vi.fn();
    fixture.componentInstance.regenerated.subscribe(regenerated);
    typePassword(element, 'mot-de-passe-actuel');
    submit(element);
    await fixture.whenStable();
    expect(regenerateRecoveryPhrase).toHaveBeenCalledWith('mot-de-passe-actuel');
    expect(regenerated).toHaveBeenCalled();
    expect(element.textContent).toContain('zoologie');
    expect(await axeViolations(element)).toEqual([]);

    [...element.querySelectorAll('button')].find((b) => b.textContent?.includes('J’ai noté ma phrase'))!.click();
    await fixture.whenStable();
    expect(element.textContent).not.toContain('zoologie');
    expect(element.querySelector<HTMLInputElement>('#mot-de-passe-phrase')?.value).toBe('');
  });

  it('signale un mot de passe actuel incorrect', async () => {
    expect(regenerateErrorMessage(apiError(403, 'INVALID_CURRENT_PASSWORD', 'x'))).toBe('Le mot de passe actuel est incorrect.');
    regenerateRecoveryPhrase.mockRejectedValue(apiError(403, 'INVALID_CURRENT_PASSWORD', 'x'));
    const { fixture, element } = await render(configured);
    typePassword(element, 'faux');
    submit(element);
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Le mot de passe actuel est incorrect.');
  });

  it('ne demande rien au serveur sans mot de passe', async () => {
    const { fixture, element } = await render(configured);
    submit(element);
    await fixture.whenStable();
    expect(regenerateRecoveryPhrase).not.toHaveBeenCalled();
    expect(element.textContent).toContain('Saisissez le mot de passe actuel.');
  });
});
