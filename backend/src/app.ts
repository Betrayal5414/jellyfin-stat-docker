import express, { type Express } from 'express';
import type { AppDependencies } from './container.js';
import { errorHandler, notFoundHandler } from './http/middlewares/error-handler.js';
import { requestLogger } from './http/middlewares/request-logger.js';
import { apiSecurityHeaders } from './http/middlewares/security.js';
import { serveFrontend } from './http/frontend.js';
import { createApiRouter } from './http/routes.js';

/** Application Express : l'API et, en production (`FRONTEND_DIR`), l'interface Angular compilée, sous le même préfixe. */
export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  // Proxy inverse digne de confiance pour X-Forwarded-For et X-Forwarded-Proto (TRUST_PROXY, boucle locale par défaut).
  app.set('trust proxy', deps.config.server.trustProxy);

  app.use(requestLogger(deps.logger));

  const apiBase = `${deps.config.server.basePath}/api/v1`;
  app.use(apiBase, apiSecurityHeaders, express.json({ limit: '100kb' }), createApiRouter(deps));
  app.use(apiBase, notFoundHandler);
  if (deps.config.frontendDir) serveFrontend(app, deps.config.server.basePath, deps.config.frontendDir, deps.logger);

  app.use(errorHandler(deps.logger));
  return app;
}
