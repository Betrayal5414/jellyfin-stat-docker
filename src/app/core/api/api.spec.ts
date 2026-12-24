import { HttpErrorResponse } from '@angular/common/http';
import type { ApiErrorBody } from '@contracts';
import { apiErrorMessage, connectionWarnings, realtimeDetail, translatedMessage } from './api';

function apiError(status: number, error: ApiErrorBody['error'] | string): HttpErrorResponse {
  return new HttpErrorResponse({ status, error: typeof error === 'string' ? error : { error } });
}

describe('apiErrorMessage', () => {
  it('affiche la traduction de la clé plutôt que le message anglais', () => {
    expect(apiErrorMessage(apiError(404, { code: 'NOT_FOUND', key: 'common.notFound', message: 'Resource not found.' }))).toBe('Ressource introuvable.');
  });

  it('insère les valeurs de la clé', () => {
    const error = apiError(429, { code: 'TOO_MANY_ATTEMPTS', key: 'auth.tooManyAttempts', params: { minutes: 2 }, message: 'Too many attempts.' });
    expect(apiErrorMessage(error)).toBe('Trop de tentatives. Réessayez dans 2 minutes.');
    const single = apiError(429, { code: 'TOO_MANY_ATTEMPTS', key: 'auth.tooManyAttempts', params: { minutes: 1 }, message: 'Too many attempts.' });
    expect(apiErrorMessage(single)).toBe('Trop de tentatives. Réessayez dans 1 minute.');
  });

  it('affiche tel quel le message d’une erreur sans clé', () => {
    expect(apiErrorMessage(apiError(500, { code: 'INTERNAL_ERROR', message: 'connect ECONNREFUSED' }))).toBe('connect ECONNREFUSED');
  });

  it('affiche le message quand la clé est inconnue (serveur plus récent)', () => {
    const error = apiError(400, { code: 'VALIDATION_ERROR', key: 'zzz' as never, message: 'Something new.' });
    expect(apiErrorMessage(error)).toBe('Something new.');
  });

  it('garde ses textes de repli', () => {
    expect(apiErrorMessage(new Error('x'))).toBe('Une erreur inattendue est survenue.');
    expect(apiErrorMessage(new HttpErrorResponse({ status: 0 }))).toContain('Le serveur ne répond pas');
    expect(apiErrorMessage(apiError(502, '<html>'))).toBe('Le serveur a rencontré une erreur. Réessayez dans un instant.');
    expect(apiErrorMessage(apiError(418, '<html>'))).toBe('La requête a échoué (code 418).');
  });
});

describe('textes du serveur traduits par leur clé', () => {
  it('traduit l’état du suivi en direct, ou le garde tel quel sans clé', () => {
    expect(realtimeDetail({ detail: 'demo mode', detailKey: 'realtime.demo' })).toBe('mode démonstration');
    expect(realtimeDetail({ detail: 'WebSocket unavailable after 3 attempts: polling', detailKey: 'realtime.pollingAfterFailures', detailParams: { failures: 3 } })).toBe(
      'WebSocket indisponible après 3 essais : interrogation régulière',
    );
    expect(realtimeDetail({ detail: 'ECONNRESET' })).toBe('ECONNRESET');
    expect(realtimeDetail({ detail: null })).toBeNull();
  });

  it('traduit les avertissements du test de connexion', () => {
    const result = { warnings: ['Unsupported Jellyfin version (10.8.0): 10.10 minimum.'], warningDetails: [{ key: 'jellyfinTest.unsupportedVersion' as const, params: { version: '10.8.0' } }] };
    expect(connectionWarnings(result)).toEqual(['Version de Jellyfin non prise en charge (10.8.0) : 10.10 minimum.']);
    expect(connectionWarnings({ warnings: ['ancien texte'] })).toEqual(['ancien texte']);
  });

  it('traduit l’échec d’une installation', () => {
    expect(translatedMessage({ key: 'install.rolledBack', message: 'rolled back' })).toBe('La nouvelle version ne répondait pas : retour automatique à la version précédente.');
    expect(translatedMessage({ key: 'install.failedWithCode', params: { code: 7 }, message: '' })).toBe('L’installation a échoué (code 7) : voir le journal ci-dessous.');
  });
});
