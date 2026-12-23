import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { JellyfinTestResponse } from '@contracts';
import { jellyfinSettings } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { SetupState } from '../../../core/setup/setup-state';
import { SetupJellyfinForm } from './setup-jellyfin-form';

const success: JellyfinTestResponse = {
  ok: true,
  latencyMs: 42,
  server: { id: 'srv', name: 'Maison', version: '12.4.0' },
  userCount: 15,
  capabilities: { supported: true, sessionsWebSocket: true },
  warnings: [],
};
const failure: JellyfinTestResponse = { ok: false, error: { code: 'JELLYFIN_UNAVAILABLE', message: 'Jellyfin est injoignable à cette adresse.' } };
const VALUES = { url: 'http://127.0.0.1:8096/jellyfin', apiKey: '0123456789abcdef0123456789abcdef' };

describe('assistant : connexion Jellyfin', () => {
  let http: HttpTestingController;
  let markJellyfinConfigured: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    markJellyfinConfigured = vi.fn();
    TestBed.configureTestingModule({
      imports: [SetupJellyfinForm],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus(), { provide: SetupState, useValue: { markJellyfinConfigured } }],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(optional = false): Promise<{ fixture: ComponentFixture<SetupJellyfinForm>; element: HTMLElement; done: ReturnType<typeof vi.fn> }> {
    const fixture = TestBed.createComponent(SetupJellyfinForm);
    fixture.componentRef.setInput('optional', optional);
    const done = vi.fn();
    fixture.componentInstance.done.subscribe(done);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement, done };
  }

  function type(element: HTMLElement, selector: string, value: string): void {
    const input = element.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
  }

  const settle = async (fixture: ComponentFixture<unknown>) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
  };

  const fill = (element: HTMLElement) => {
    type(element, '#assistant-jellyfin-adresse', VALUES.url);
    type(element, '#assistant-jellyfin-cle', VALUES.apiKey);
  };
  const submit = (element: HTMLElement) => element.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
  const button = (element: HTMLElement, label: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((candidate) => candidate.textContent?.includes(label));

  it('place le focus sur le titre de l’étape et ne présente aucune violation AXE', async () => {
    const { element } = await render();
    expect(document.activeElement?.id).toBe('titre-jellyfin');
    expect(button(element, 'Passer cette étape')).toBeUndefined();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('teste la connexion, l’enregistre puis termine l’étape', async () => {
    const { fixture, element, done } = await render();
    fill(element);
    submit(element);
    await settle(fixture);
    const test = http.expectOne('api/v1/settings/jellyfin/test');
    expect(test.request.body).toEqual(VALUES);
    test.flush(success);
    await settle(fixture);
    const save = http.expectOne((request) => request.method === 'PUT' && request.url === 'api/v1/settings/jellyfin');
    expect(save.request.body).toEqual(VALUES);
    save.flush(jellyfinSettings);
    await settle(fixture);
    expect(markJellyfinConfigured).toHaveBeenCalled();
    expect(done).toHaveBeenCalled();
  });

  it('n’enregistre rien si le test échoue, puis propose d’enregistrer sans tester', async () => {
    const { fixture, element, done } = await render();
    fill(element);
    submit(element);
    await settle(fixture);
    http.expectOne('api/v1/settings/jellyfin/test').flush(failure);
    await settle(fixture);
    http.expectNone((request) => request.method === 'PUT');
    expect(element.textContent).toContain('Échec du test de connexion : Jellyfin est injoignable à cette adresse.');
    expect(await axeViolations(element)).toEqual([]);

    button(element, 'Enregistrer sans tester')!.click();
    await settle(fixture);
    http.expectOne((request) => request.method === 'PUT' && request.url === 'api/v1/settings/jellyfin').flush(jellyfinSettings);
    await settle(fixture);
    expect(done).toHaveBeenCalled();
  });

  it('exige l’adresse et la clé', async () => {
    const { fixture, element } = await render();
    type(element, '#assistant-jellyfin-adresse', '');
    type(element, '#assistant-jellyfin-cle', 'courte');
    submit(element);
    await settle(fixture);
    http.expectNone('api/v1/settings/jellyfin/test');
    expect(element.textContent).toContain('Saisissez une adresse commençant par http:// ou https://.');
    expect(element.textContent).toContain('Saisissez la clé API (au moins 16 caractères).');
  });

  it('peut être passée en mode démonstration', async () => {
    const { fixture, element, done } = await render(true);
    expect(element.textContent).toContain('Mode démonstration');
    button(element, 'Passer cette étape')!.click();
    await settle(fixture);
    expect(done).toHaveBeenCalled();
    expect(markJellyfinConfigured).not.toHaveBeenCalled();
    expect(await axeViolations(element)).toEqual([]);
  });
});
