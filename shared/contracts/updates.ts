import type { ApiMessageKey, ApiMessageParams } from './index.js';
// --- Mises à jour proposées par l'application (phase 27, décision D15) ----------------------

/**
 * Pourquoi les mises à jour ne sont pas proposées ici (développement, démonstration, installation inconnue).
 * `docker` : image Docker, mise à jour par `docker compose pull && docker compose up -d` ; les versions restent
 * vérifiées (dépôt public, sans jeton).
 */
export type UpdatesUnavailableReason = 'not_production' | 'demo' | 'docker' | 'install_not_found' | 'signing_key_missing';

/** Étape d'une installation lancée depuis l'interface. */
export type UpdateInstallState = 'downloading' | 'verifying' | 'installing' | 'succeeded' | 'failed';

/** Dernière version publiée (Release GitHub), telle que lue lors de la dernière vérification. */
export interface UpdateReleaseDto {
  /** Étiquette du tag, par exemple `v0.8.1`. */
  tag: string;
  /** Version sans le « v », par exemple `0.8.1`. */
  version: string;
  /** Notes de la version (section du changelog, Markdown). */
  notes: string;
  /** Date ISO 8601 de publication. */
  publishedAt: string | null;
  /** Page de la Release sur GitHub. */
  url: string;
  /** L'archive signée est-elle jointe à la Release ? Sans elle, l'installation n'est pas possible. */
  installable: boolean;
}

export interface UpdateInstallDto {
  state: UpdateInstallState;
  /** Version visée (`0.8.1`). */
  version: string;
  startedAt: string;
  finishedAt: string | null;
  /** Explication en cas d'échec (en anglais) ; l'interface préfère la traduction de `messageKey`. */
  message: string | null;
  messageKey?: ApiMessageKey;
  messageParams?: ApiMessageParams;
  /** Code de sortie du script d'installation, s'il s'est terminé. */
  exitCode?: number;
  /** Dernières lignes du journal de l'installation (échec seulement). */
  logTail: string[];
}

export interface UpdateStatusResponse {
  /** Les mises à jour sont-elles possibles sur cette installation ? */
  available: boolean;
  unavailableReason: UpdatesUnavailableReason | null;
  /** Version en service (`0.8`). */
  currentVersion: string;
  /** Dépôt GitHub (`propriétaire/dépôt`) ; `null` si inconnu. */
  repository: string | null;
  /** Le dépôt vient-il de la version installée (inscrit par GitHub dans l'archive) ? Sinon, il a été saisi. */
  repositoryDetected: boolean;
  /** Un jeton est-il enregistré ? Le jeton lui-même n'est jamais renvoyé. */
  hasToken: boolean;
  /** Date ISO 8601 de la dernière vérification (réussie ou non). */
  lastCheckAt: string | null;
  /** Erreur de la dernière vérification (en anglais) ; `null` si elle a réussi. */
  lastError: string | null;
  /** Clé de cette erreur, absente pour une erreur technique. */
  lastErrorKey?: ApiMessageKey;
  lastErrorParams?: ApiMessageParams;
  /** Dernière Release trouvée ; `null` si aucune (ou pas encore vérifié). */
  latest: UpdateReleaseDto | null;
  /** Une version plus récente que celle en service est-elle disponible ? */
  updateAvailable: boolean;
  /** Dernière installation lancée depuis l'interface ; `null` si aucune. */
  install: UpdateInstallDto | null;
}

/**
 * `PUT /updates/settings` : nouveau jeton et, si la version installée ne connaît pas son dépôt, le dépôt.
 * Sans `token`, le jeton enregistré est gardé.
 */
export interface UpdateSettingsRequest {
  repository?: string;
  token?: string;
}

/** `POST /updates/install` : mot de passe du compte, confirmé avant l'installation. */
export interface UpdateInstallRequest {
  password: string;
}
