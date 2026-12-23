import packageJson from '../package.json' with { type: 'json' };

export const APP_NAME = 'Jellyfin Stat';
export const APP_VERSION: string = packageJson.version;

/**
 * Dépôt GitHub d'où vient cette version (`propriétaire/dépôt`), inscrit dans l'archive par
 * `deploy/package-release.sh` ; `null` hors d'une version publiée (développement, tests).
 */
const releaseRepository = (packageJson as { releaseRepository?: unknown }).releaseRepository;
export const RELEASE_REPOSITORY: string | null =
  typeof releaseRepository === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(releaseRepository) ? releaseRepository : null;
