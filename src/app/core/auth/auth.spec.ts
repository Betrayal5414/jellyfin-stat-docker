import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, type ActivatedRouteSnapshot, type RouterStateSnapshot, type UrlTree } from '@angular/router';
import { MessageService } from '@openng/optimus-ui/api';
import { firstValueFrom } from 'rxjs';
import { SILENT_ERRORS, apiUrl } from '../api/api';
import { csrfInterceptor } from '../api/csrf.interceptor';
import { errorInterceptor } from '../api/error.interceptor';
import { authGuard, guestGuard, setupGuard } from './auth.guards';
import { SetupState } from '../setup/setup-state';
import { AuthService, safeReturnUrl } from './auth.service';

const session = { user: { id: 'account', name: 'secours' }, expiresAt: '2026-11-30T12:00:00.000Z' };
const READY = { accountCreated: true, jellyfinConfigured: true, jellyfinRequired: true, historyImportPending: false };
const UNAUTHENTICATED = { error: { code: 'UNAUTHENTICATED', message: 'Authentification requise.' } };
const DENIED = { status: 401, statusText: 'Non autorisé' };

describe('authentification et appels à l’API', () => {
  let http: HttpTestingController;
  let messages: MessageService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([csrfInterceptor, errorInterceptor])),
        provideHttpClientTesting(),
        MessageService,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    messages = TestBed.inject(MessageService);
    vi.spyOn(messages, 'add');
  });

  afterEach(() => http.verify());

  it('n’accepte comme adresse de retour que des pages internes', () => {
    expect(safeReturnUrl('/historique?page=2')).toBe('/historique?page=2');
    expect(safeReturnUrl('https://exemple.org')).toBe('/');
    expect(safeReturnUrl('//exemple.org')).toBe('/');
    expect(safeReturnUrl('/connexion?retour=/x')).toBe('/');
    expect(safeReturnUrl(undefined)).toBe('/');
  });

  it('ajoute l’en-tête anti-CSRF aux écritures vers l’API, et seulement à elles', () => {
    const client = TestBed.inject(HttpClient);
    client.get(apiUrl('stats/overview')).subscribe();
    client.post(apiUrl('auth/logout'), null).subscribe();
    client.post('https://ailleurs.example/x', null).subscribe();
    expect(http.expectOne(apiUrl('stats/overview')).request.headers.has('X-Requested-With')).toBe(false);
    expect(http.expectOne(apiUrl('auth/logout')).request.headers.get('X-Requested-With')).toBe('jellyfin-stat');
    expect(http.expectOne('https://ailleurs.example/x').request.headers.has('X-Requested-With')).toBe(false);
    http.match(() => true).forEach((request) => request.flush({}));
  });

  it('notifie une erreur serveur avec le message de l’API, sauf si l’appelant la gère', async () => {
    const client = TestBed.inject(HttpClient);
    const failing = firstValueFrom(client.get(apiUrl('stats/overview')));
    http.expectOne(apiUrl('stats/overview')).flush({ error: { code: 'INTERNAL_ERROR', message: 'Erreur interne du serveur.' } }, { status: 500, statusText: 'Erreur' });
    await expect(failing).rejects.toBeTruthy();
    expect(messages.add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'error', detail: 'Erreur interne du serveur.' }));

    vi.mocked(messages.add).mockClear();
    const silent = firstValueFrom(client.get(apiUrl('stats/overview'), { context: new HttpContext().set(SILENT_ERRORS, true) }));
    http.expectOne(apiUrl('stats/overview')).flush(null, { status: 500, statusText: 'Erreur' });
    await expect(silent).rejects.toBeTruthy();
    expect(messages.add).not.toHaveBeenCalled();
  });

  it('vérifie la session une seule fois, puis ouvre ou refuse les pages protégées', async () => {
    const auth = TestBed.inject(AuthService);
    const router = TestBed.inject(Router);
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/historique' } as RouterStateSnapshot;

    const first = TestBed.runInInjectionContext(() => authGuard(route, state)) as Promise<boolean | UrlTree>;
    const second = auth.ensureSession();
    http.expectOne(apiUrl('setup/status')).flush(READY);
    await new Promise((resolve) => setTimeout(resolve, 0));
    http.expectOne(apiUrl('auth/me')).flush(UNAUTHENTICATED, DENIED);
    const refused = await first;
    expect(await second).toBe(false);
    expect(router.serializeUrl(refused as UrlTree)).toBe('/connexion?retour=%2Fhistorique');
    // Erreur gérée : ni notification, ni nouvelle requête.
    expect(messages.add).not.toHaveBeenCalled();
    expect(await auth.ensureSession()).toBe(false);

    const login = auth.login({ username: 'secours', password: 'mot-de-passe' });
    const request = http.expectOne(apiUrl('auth/login'));
    expect(request.request.headers.get('X-Requested-With')).toBe('jellyfin-stat');
    request.flush(session);
    expect(await login).toEqual(session.user);
    expect(auth.user()).toEqual(session.user);
    expect(await TestBed.runInInjectionContext(() => authGuard(route, state))).toBe(true);

    // Page de connexion alors qu'on est déjà connecté : retour à la page demandée.
    const guestRoute = { queryParamMap: new Map([['retour', '/films']]) } as unknown as ActivatedRouteSnapshot;
    const redirect = (await TestBed.runInInjectionContext(() => guestGuard(guestRoute, state))) as UrlTree;
    expect(router.serializeUrl(redirect)).toBe('/films');
  });

  it('renvoie vers la connexion quand la session expire pendant l’utilisation', async () => {
    const auth = TestBed.inject(AuthService);
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const login = auth.login({ username: 'secours', password: 'mot-de-passe' });
    http.expectOne(apiUrl('auth/login')).flush(session);
    await login;

    const failing = firstValueFrom(TestBed.inject(HttpClient).get(apiUrl('stats/overview')));
    http.expectOne(apiUrl('stats/overview')).flush({ error: { code: 'UNAUTHENTICATED', message: 'Authentification requise.' } }, { status: 401, statusText: 'Non autorisé' });
    await expect(failing).rejects.toBeTruthy();
    expect(auth.user()).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/connexion'], { queryParams: { retour: '/' } });
    expect(messages.add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'warn', summary: 'Session expirée' }));
  });
  it('envoie vers l’assistant tant que le compte n’existe pas, sans vérifier la session', async () => {
    const router = TestBed.inject(Router);
    const route = { queryParamMap: new Map() } as unknown as ActivatedRouteSnapshot;
    const state = { url: '/historique' } as RouterStateSnapshot;
    const guarded = TestBed.runInInjectionContext(() => authGuard(route, state)) as Promise<UrlTree>;
    http.expectOne(apiUrl('setup/status')).flush({ accountCreated: false, jellyfinConfigured: false, jellyfinRequired: true, historyImportPending: false });
    expect(router.serializeUrl(await guarded)).toBe('/premier-lancement');
    // L'état est mémorisé : la page de connexion redirige aussi, sans nouvelle requête.
    expect(router.serializeUrl((await TestBed.runInInjectionContext(() => guestGuard(route, state))) as UrlTree)).toBe('/premier-lancement');
    expect(await TestBed.runInInjectionContext(() => setupGuard(route, state))).toBe(true);
  });

  it('renvoie à l’assistant tant que Jellyfin n’est pas relié, puis le ferme une fois terminé', async () => {
    const auth = TestBed.inject(AuthService);
    const router = TestBed.inject(Router);
    auth.startSession(session);
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/films' } as RouterStateSnapshot;
    const guarded = TestBed.runInInjectionContext(() => authGuard(route, state)) as Promise<UrlTree>;
    http.expectOne(apiUrl('setup/status')).flush({ accountCreated: true, jellyfinConfigured: false, jellyfinRequired: true, historyImportPending: false });
    expect(router.serializeUrl(await guarded)).toBe('/premier-lancement');
    expect(await TestBed.runInInjectionContext(() => setupGuard(route, state))).toBe(true);

    TestBed.inject(SetupState).markJellyfinConfigured();
    expect(await TestBed.runInInjectionContext(() => authGuard(route, state))).toBe(true);
    expect(router.serializeUrl((await TestBed.runInInjectionContext(() => setupGuard(route, state))) as UrlTree)).toBe('/');
  });

  it('garde l’assistant ouvert tant que la reprise d’un historique n’est ni faite ni passée', async () => {
    const auth = TestBed.inject(AuthService);
    const router = TestBed.inject(Router);
    auth.startSession(session);
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/' } as RouterStateSnapshot;
    const guarded = TestBed.runInInjectionContext(() => authGuard(route, state)) as Promise<UrlTree>;
    http.expectOne(apiUrl('setup/status')).flush({ ...READY, historyImportPending: true });
    expect(router.serializeUrl(await guarded)).toBe('/premier-lancement');

    TestBed.inject(SetupState).historyImportDone();
    expect(await TestBed.runInInjectionContext(() => authGuard(route, state))).toBe(true);
  });

  it('demande de se connecter pour finir l’assistant quand le compte existe déjà', async () => {
    const router = TestBed.inject(Router);
    const guarded = TestBed.runInInjectionContext(() => setupGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)) as Promise<UrlTree>;
    http.expectOne(apiUrl('setup/status')).flush({ accountCreated: true, jellyfinConfigured: false, jellyfinRequired: true, historyImportPending: false });
    await new Promise((resolve) => setTimeout(resolve, 0));
    http.expectOne(apiUrl('auth/me')).flush(UNAUTHENTICATED, DENIED);
    expect(router.serializeUrl(await guarded)).toBe('/connexion?retour=%2Fpremier-lancement');
  });

  it('crée le compte au premier lancement et ouvre la session', async () => {
    const setup = TestBed.inject(SetupState);
    const loaded = setup.load();
    http.expectOne(apiUrl('setup/status')).flush({ accountCreated: false, jellyfinConfigured: false, jellyfinRequired: false, historyImportPending: false });
    await loaded;
    const created = setup.createAccount({ setupCode: 'ABCD-EFGH-JKLM', username: 'secours', password: 'mot-de-passe-long' });
    const request = http.expectOne(apiUrl('setup/account'));
    expect(request.request.headers.get('X-Requested-With')).toBe('jellyfin-stat');
    request.flush(session);
    await created;
    expect(TestBed.inject(AuthService).user()).toEqual(session.user);
    expect(setup.status()).toMatchObject({ accountCreated: true, historyImportPending: true });
  });
});
