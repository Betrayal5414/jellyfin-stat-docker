import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type Express, type Response } from 'express';
import type { Logger } from '../lib/logger.js';

/** Fichier compilé par Angular avec une empreinte dans son nom (`main-4NRT4FTB.js`) : contenu immuable. */
const HASHED_FILE = /-[A-Za-z0-9_]{8,}\.(js|css|woff2?|ttf|eot|svg|png|jpe?g|webp|ico)$/;

function htmlHeaders(res: Response): void {
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
}

/**
 * Interface Angular compilée, servie sous `basePath` par le même processus que l'API (une seule
 * origine, pas de CORS ; décision D1). À appeler après les routes de l'API.
 * - fichiers à empreinte : un an en cache ; `index.html` : revalidé à chaque fois (nouvelle version vue aussitôt) ;
 * - toute autre adresse GET de l'interface renvoie `index.html` (routes d'Angular : `/historique/12`…).
 * Sans `index.html` dans le dossier, rien n'est servi et un avertissement est journalisé.
 */
export function serveFrontend(app: Express, basePath: string, directory: string, logger: Logger): void {
  const root = path.resolve(directory);
  const index = path.join(root, 'index.html');
  if (!existsSync(index)) {
    logger.warn({ directory: root }, 'interface compilée introuvable (FRONTEND_DIR) : seule l’API est servie');
    return;
  }

  const mount = basePath || '/';
  // `/jellyfin-stat` sans barre finale : les chemins relatifs d'Angular ont besoin de `/jellyfin-stat/`.
  // (Express confond par défaut les deux formes : seule celle sans barre finale est redirigée.)
  if (basePath) {
    app.get(basePath, (req, res, next) => (req.path.endsWith('/') ? next() : res.redirect(301, `${basePath}/`)));
  }
  app.use(
    mount,
    express.static(root, {
      index: false,
      fallthrough: true,
      setHeaders: (res, file) => {
        if (file === index) htmlHeaders(res);
        else res.setHeader('Cache-Control', HASHED_FILE.test(file) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    }),
  );
  app.get(`${basePath}/{*route}`, (_req, res) => {
    htmlHeaders(res);
    res.sendFile(index);
  });
  logger.info({ directory: root, basePath: mount }, 'interface compilée servie');
}
