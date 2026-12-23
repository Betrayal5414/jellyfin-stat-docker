import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { SETUP_PATH, SetupState, setupPending } from '../setup/setup-state';
import { AuthService, LOGIN_PATH, RETURN_PARAM, safeReturnUrl } from './auth.service';

/**
 * Pages protégées : sans compte, renvoie vers l'assistant de premier lancement ; sans session, vers
 * la connexion en retenant la page demandée ; connexion Jellyfin manquante, vers l'assistant.
 */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const setup = inject(SetupState);
  const router = inject(Router);
  const status = await setup.load();
  if (status && !status.accountCreated) return router.parseUrl(SETUP_PATH);
  if (!(await auth.ensureSession())) {
    return router.createUrlTree([LOGIN_PATH], { queryParams: { [RETURN_PARAM]: safeReturnUrl(state.url) } });
  }
  if (status && setupPending(status)) return router.parseUrl(SETUP_PATH);
  return true;
};

/** Page de connexion : sans compte, l'assistant ; déjà connecté, directement l'application. */
export const guestGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService);
  const setup = inject(SetupState);
  const router = inject(Router);
  const status = await setup.load();
  if (status && !status.accountCreated) return router.parseUrl(SETUP_PATH);
  if (!(await auth.ensureSession())) return true;
  return router.parseUrl(safeReturnUrl(route.queryParamMap.get(RETURN_PARAM)));
};

/**
 * Assistant de premier lancement : ouvert tant qu'il reste une étape. Le compte une fois créé, la
 * seconde étape (Jellyfin) exige d'être connecté. Assistant terminé : retour à l'application.
 * Serveur injoignable : la page s'affiche et propose de réessayer.
 */
export const setupGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const setup = inject(SetupState);
  const router = inject(Router);
  const status = await setup.load();
  if (!status || !status.accountCreated) return true;
  if (!(await auth.ensureSession())) {
    return router.createUrlTree([LOGIN_PATH], { queryParams: { [RETURN_PARAM]: SETUP_PATH } });
  }
  return setupPending(status) ? true : router.parseUrl('/');
};
