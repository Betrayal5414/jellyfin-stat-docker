import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HttpError } from '../../../src/http/http-error.js';
import { serverMessage } from '../../../src/http/messages.js';
import { errorHandler, notFoundHandler } from '../../../src/http/middlewares/error-handler.js';
import { createLogger } from '../../../src/lib/logger.js';

const logger = createLogger({ level: 'silent', appEnv: 'test' });

function app(route: express.RequestHandler) {
  const server = express();
  server.use(express.json({ limit: '1kb' }));
  server.post('/test', route);
  server.get('/test', route);
  server.use(notFoundHandler);
  server.use(errorHandler(logger));
  return server;
}

const fail = (error: unknown): express.RequestHandler => () => {
  throw error;
};

describe('gestionnaire d’erreurs : clés des messages', () => {
  it('renvoie la clé et le message anglais d’un corps JSON invalide', async () => {
    const response = await request(app(fail(new Error('jamais atteint'))))
      .post('/test')
      .set('Content-Type', 'application/json')
      .send('{ pas du json');
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: { code: 'INVALID_JSON', key: 'common.invalidJson', message: 'Invalid JSON body.' } });
  });

  it('renvoie la clé d’une requête trop volumineuse', async () => {
    const response = await request(app(fail(new Error('jamais atteint'))))
      .post('/test')
      .send({ text: 'x'.repeat(2000) });
    expect(response.status).toBe(413);
    expect(response.body.error).toMatchObject({ code: 'PAYLOAD_TOO_LARGE', key: 'common.payloadTooLarge' });
  });

  it('renvoie la clé des données invalides, avec le détail', async () => {
    const response = await request(app(() => z.object({ a: z.string() }).parse({}))).get('/test');
    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({ code: 'VALIDATION_ERROR', key: 'common.invalidData', message: 'Invalid data.' });
    expect(response.body.error.details).toHaveLength(1);
  });

  it('renvoie la clé d’une adresse inconnue', async () => {
    const response = await request(app(fail(new Error('jamais atteint')))).get('/ailleurs');
    expect(response.status).toBe(404);
    expect(response.body.error).toEqual({ code: 'NOT_FOUND', key: 'common.notFound', message: 'Resource not found.' });
  });

  it('renvoie la clé et les valeurs d’une HttpError, message en anglais', async () => {
    const error = new HttpError(429, 'TOO_MANY_ATTEMPTS', 'auth.tooManyAttempts', { params: { minutes: 2 }, headers: { 'Retry-After': '120' } });
    expect(error.message).toBe('Too many attempts. Try again in 2 minutes.');
    const response = await request(app(fail(error))).get('/test');
    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBe('120');
    expect(response.body).toEqual({
      error: { code: 'TOO_MANY_ATTEMPTS', key: 'auth.tooManyAttempts', params: { minutes: 2 }, message: 'Too many attempts. Try again in 2 minutes.' },
    });
  });

  it('renvoie la clé d’une erreur interne sans détail', async () => {
    const response = await request(app(fail(new Error('secret interne')))).get('/test');
    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: { code: 'INTERNAL_ERROR', key: 'common.internalError', message: 'Internal server error.' } });
  });

  it('écrit le singulier en anglais', () => {
    expect(serverMessage('auth.tooManyAttempts', { minutes: 1 })).toBe('Too many attempts. Try again in 1 minute.');
  });
});
