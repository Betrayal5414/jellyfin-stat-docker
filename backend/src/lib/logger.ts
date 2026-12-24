import { pino, type DestinationStream, type Logger } from 'pino';
import type { AppEnv, LogLevel } from '../config/env.js';

export type { Logger } from 'pino';

/**
 * Chemins masqués dans tous les logs : secrets, mots de passe, jetons, cookies.
 * Les jokers ne couvrent qu'un niveau (syntaxe pino / fast-redact).
 */
export const REDACTED_PATHS = [
  'password',
  '*.password',
  'Pw',
  '*.Pw',
  'apiKey',
  '*.apiKey',
  'token',
  '*.token',
  'accessToken',
  '*.accessToken',
  'AccessToken',
  '*.AccessToken',
  'secretKey',
  '*.secretKey',
  'passwordHash',
  '*.passwordHash',
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-emby-token"]',
  'res.headers["set-cookie"]',
] as const;

export const REDACTION_CENSOR = '[redacted]';

export interface LoggerOptions {
  level: LogLevel;
  appEnv: AppEnv;
}

/**
 * Logs JSON structurés sur la sortie standard. En production, le service systemd
 * redirige cette sortie vers un fichier (voir le guide de déploiement).
 */
export function createLogger(options: LoggerOptions, destination?: DestinationStream): Logger {
  const config = {
    level: options.level,
    base: { app: 'jellyfin-stat', env: options.appEnv },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: [...REDACTED_PATHS], censor: REDACTION_CENSOR },
  };
  return destination ? pino(config, destination) : pino(config);
}
