import { z } from 'zod';

/**
 * Configuration du backend, lue depuis les variables d'environnement (fichier `.env`
 * chargé par `node --env-file`). Toute la validation est centralisée ici : le reste du
 * code ne lit jamais `process.env` directement.
 */

export const APP_ENVS = ['development', 'demo', 'test', 'production'] as const;
export type AppEnv = (typeof APP_ENVS)[number];

export const DATA_SOURCES = ['jellyfin', 'demo'] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

/**
 * Façon dont l'application est installée : `server` (serveur sans Docker, écoute locale derrière un proxy
 * inverse, mises à jour depuis l'interface) ou `docker` (image publique : écoute sur toutes les interfaces du
 * conteneur, mises à jour en téléchargeant la nouvelle image).
 */
export const DEPLOY_MODES = ['server', 'docker'] as const;
export type DeployMode = (typeof DEPLOY_MODES)[number];

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);
const SECRET_KEY_BYTES = 32;

/** Une variable définie mais vide (`VAR=`) est traitée comme absente. */
const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalText = z.preprocess(emptyToUndefined, z.string().trim().min(1).optional());

const port = (fallback: number) =>
  z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65_535).default(fallback));

/**
 * Commande externe (outil MariaDB), découpée sur les espaces et lancée **sans shell** : ni guillemets,
 * ni redirection, ni variable. Exemple : `docker exec -i -e MYSQL_PWD conteneur mariadb-dump`.
 */
const command = (fallback: string) =>
  z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .regex(/^[^"'`$|;&<>\\]+$/, 'commande simple attendue : ni guillemets, ni $, ni |, ;, &, <, >, \\')
      .default(fallback)
      .transform((value) => value.split(/\s+/)),
  );

const envSchema = z
  .object({
    APP_ENV: z.enum(APP_ENVS),
    DEPLOY_MODE: z.preprocess(emptyToUndefined, z.enum(DEPLOY_MODES).default('server')),
    HOST: z.preprocess(emptyToUndefined, z.string().trim().default('127.0.0.1')),
    PORT: port(38_864),
    // Proxy inverse dont X-Forwarded-For et X-Forwarded-Proto sont crus (réglage « trust proxy » d'Express) :
    // adresse, sous-réseau, liste séparée par des virgules, ou nombre de proxys. Jamais toutes les adresses.
    // Par défaut : la boucle locale, plus les réseaux privés en Docker (voir loadConfig).
    TRUST_PROXY: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .refine(
          (value) => !['true', '*'].includes(value.toLowerCase()),
          'ne peut pas faire confiance à toutes les adresses (un client pourrait se faire passer pour un autre) : indiquer l’adresse ou le sous-réseau du proxy',
        )
        .transform((value): string | number => (/^\d+$/.test(value) ? Number(value) : value))
        .optional(),
    ),
    BASE_PATH: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .regex(
          /^(\/[a-z0-9][a-z0-9-]*)*$/,
          'doit être vide ou de la forme /mon-chemin (minuscules, chiffres, tirets, sans / final)',
        )
        .default(''),
    ),
    DB_HOST: z.preprocess(emptyToUndefined, z.string().trim().default('127.0.0.1')),
    DB_PORT: port(3306),
    DB_NAME: z.string().trim().regex(/^[A-Za-z0-9_]+$/, 'lettres, chiffres et _ uniquement'),
    DB_USER: z.string().trim().min(1),
    DB_PASSWORD: z.string().min(1),
    APP_SECRET_KEY: z
      .string()
      .trim()
      .refine(
        (value) => Buffer.from(value, 'base64').length === SECRET_KEY_BYTES,
        `doit être une clé de ${SECRET_KEY_BYTES} octets encodée en base64`,
      ),
    SESSION_TTL_HOURS: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().min(1).max(8_760).default(168),
    ),
    DATA_SOURCE: z.preprocess(emptyToUndefined, z.enum(DATA_SOURCES).default('jellyfin')),
    LOG_LEVEL: z.preprocess(emptyToUndefined, z.enum(LOG_LEVELS).default('info')),
    BACKUP_DIR: z.preprocess(emptyToUndefined, z.string().trim().default('./backups')),
    IMPORT_DIR: z.preprocess(emptyToUndefined, z.string().trim().default('./imports')),
    FRONTEND_DIR: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    APP_HOME: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    DB_USER_HOSTS: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .default('localhost,127.0.0.1')
        .transform((value) => value.split(',').map((host) => host.trim()).filter(Boolean))
        .pipe(z.array(z.string().regex(/^[%A-Za-z0-9._:-]+$/, 'adresse attendue : localhost, 127.0.0.1, % …')).min(1)),
    ),
    DB_ADMIN_USER: z.preprocess(emptyToUndefined, z.string().trim().min(1).default('root')),
    DB_ADMIN_PASSWORD: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    DEV_DB_ROOT_PASSWORD: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    BACKUP_DUMP_COMMAND: command('mariadb-dump'),
    BACKUP_CLIENT_COMMAND: command('mariadb'),
    BACKUP_DB_HOST: optionalText,
    BACKUP_DB_PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65_535).optional()),
  })
  .superRefine((env, ctx) => {
    const fail = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });

    // Garde-fous : une base de développement ou de test ne peut jamais être confondue
    // avec la base de production, et inversement.
    switch (env.APP_ENV) {
      case 'test':
        if (!env.DB_NAME.endsWith('_test')) {
          fail('DB_NAME', 'en environnement test, le nom de la base doit se terminer par _test');
        }
        break;
      case 'development':
      case 'demo':
        if (!env.DB_NAME.endsWith('_dev')) {
          fail('DB_NAME', `en environnement ${env.APP_ENV}, le nom de la base doit se terminer par _dev`);
        }
        break;
      case 'production':
        if (/_(dev|test)$/.test(env.DB_NAME)) {
          fail('DB_NAME', 'en production, une base _dev ou _test est interdite');
        }
        // Dans un conteneur, l'écoute sur toutes ses interfaces est normale : seul le port publié est joignable.
        if (env.DEPLOY_MODE === 'server' && !LOOPBACK_HOSTS.has(env.HOST)) {
          fail('HOST', 'en production, le serveur doit écouter uniquement en local (127.0.0.1)');
        }
        if (env.DATA_SOURCE !== 'jellyfin') {
          fail('DATA_SOURCE', 'en production, la source de données doit être jellyfin');
        }
        break;
    }

    if (env.APP_ENV === 'demo' && env.DATA_SOURCE !== 'demo') {
      fail('DATA_SOURCE', 'en environnement demo, la source de données doit être demo');
    }
  });

export interface AppConfig {
  appEnv: AppEnv;
  deployMode: DeployMode;
  server: { host: string; port: number; basePath: string; trustProxy: string | number };
  db: { host: string; port: number; name: string; user: string; password: string };
  security: {
    secretKey: Buffer;
    sessionTtlHours: number;
  };
  dataSource: DataSource;
  log: { level: LogLevel };
  backupDir: string;
  /** Exports Jellystat reçus par l'interface, en attente d'import (phase 21b). */
  importDir: string;
  /** Interface Angular compilée servie par Express (production) ; `null` : seule l'API (développement). */
  frontendDir: string | null;
  /**
   * Dossier d'installation sur le serveur (celui qui contient `bin/ssh-entry.sh`, `releases/`, `shared/`),
   * pour les mises à jour depuis l'interface (phase 27). `null` : déduit du dossier de lancement.
   */
  appHome: string | null;
  /**
   * Création de la base et de l'utilisateur (`db:create`, phase 21c) : adresses d'où l'utilisateur
   * de l'application peut se connecter, et compte administrateur MariaDB (mot de passe jamais
   * stocké dans `.env` en production : saisi à l'écran, ou variable posée le temps de la commande ;
   * en développement, celui de Docker, `DEV_DB_ROOT_PASSWORD`).
   */
  provisioning: { userHosts: string[]; adminUser: string; adminPassword: string | null };
  /**
   * Outils MariaDB des sauvegardes (phase 21). `host` et `port` sont ceux vus **par l'outil** : en
   * développement, il tourne dans le conteneur Docker (127.0.0.1:3306), pas sur le poste.
   */
  backupTools: { dump: string[]; client: string[]; host: string; port: number };
  /**
   * Variables retirées encore présentes dans `.env` (ignorées) : le backend le signale au démarrage
   * pour qu'elles soient supprimées. Noms uniquement, jamais les valeurs.
   */
  obsoleteVariables: string[];
}

/**
 * Variables retirées en phase 13b : le compte et la connexion Jellyfin se créent désormais dans
 * l'assistant de premier lancement.
 */
export const OBSOLETE_VARIABLES = ['LOCAL_ADMIN_USER', 'LOCAL_ADMIN_PASSWORD_HASH', 'JELLYFIN_URL', 'JELLYFIN_API_KEY'] as const;

/** Erreur de configuration. Les messages ne contiennent jamais les valeurs (secrets). */
export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Configuration invalide :\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/**
 * Dossier depuis lequel l'utilisateur a lancé la commande. `npm --prefix backend run …` exécute le
 * script depuis `backend/`, mais npm indique le dossier d'origine dans `INIT_CWD` : les chemins
 * saisis en ligne de commande sont résolus à partir de celui-ci.
 */
export function invocationDirectory(env: Readonly<Record<string, string | undefined>> = process.env): string {
  return env['INIT_CWD'] || process.cwd();
}

/**
 * Environnement d'un processus enfant (outils MariaDB) : celui du backend (PATH, etc.), complété
 * des variables données. Seul moyen, hors de ce fichier, de transmettre l'environnement.
 */
export function childProcessEnv(extra: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
  return { ...process.env, ...extra };
}

export function loadConfig(env: Readonly<Record<string, string | undefined>> = process.env): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join('.') || '(racine)'} : ${issue.message}`),
    );
  }
  const e = result.data;
  return {
    appEnv: e.APP_ENV,
    deployMode: e.DEPLOY_MODE,
    server: {
      host: e.HOST,
      port: e.PORT,
      basePath: e.BASE_PATH,
      // En Docker, le proxy (Caddy, Nginx…) arrive par un réseau Docker, jamais par la boucle locale :
      // confiance d'office aux adresses privées (10/8, 172.16/12, 192.168/16, fc00::/7).
      trustProxy: e.TRUST_PROXY ?? (e.DEPLOY_MODE === 'docker' ? 'loopback, uniquelocal' : 'loopback'),
    },
    db: { host: e.DB_HOST, port: e.DB_PORT, name: e.DB_NAME, user: e.DB_USER, password: e.DB_PASSWORD },
    security: {
      secretKey: Buffer.from(e.APP_SECRET_KEY, 'base64'),
      sessionTtlHours: e.SESSION_TTL_HOURS,
    },
    dataSource: e.DATA_SOURCE,
    log: { level: e.LOG_LEVEL },
    backupDir: e.BACKUP_DIR,
    importDir: e.IMPORT_DIR,
    frontendDir: e.FRONTEND_DIR ?? null,
    appHome: e.APP_HOME ?? null,
    provisioning: {
      userHosts: e.DB_USER_HOSTS,
      adminUser: e.DB_ADMIN_USER,
      adminPassword: e.DB_ADMIN_PASSWORD ?? (e.APP_ENV === 'production' ? null : (e.DEV_DB_ROOT_PASSWORD ?? null)),
    },
    backupTools: {
      dump: e.BACKUP_DUMP_COMMAND,
      client: e.BACKUP_CLIENT_COMMAND,
      host: e.BACKUP_DB_HOST ?? e.DB_HOST,
      port: e.BACKUP_DB_PORT ?? e.DB_PORT,
    },
    obsoleteVariables: OBSOLETE_VARIABLES.filter((name) => emptyToUndefined(env[name]) !== undefined),
  };
}
