import { execFile } from 'node:child_process';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Point d'entrée de l'installation, le même que pour le déploiement par SSH (décision D13, puis D15). */
export const INSTALL_ENTRY = join('bin', 'ssh-entry.sh');

function isAppHome(dir: string): boolean {
  try {
    return existsSync(join(dir, INSTALL_ENTRY)) && statSync(join(dir, 'releases')).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Dossier d'installation sur le serveur : `APP_HOME` s'il est donné, sinon déduit du dossier de
 * lancement du service (`<installation>/current/backend`, soit `<installation>/releases/vX.Y/backend`
 * une fois le lien résolu). `null` hors d'une installation (développement, tests).
 */
export function resolveAppHome(configured: string | null, cwd: string = process.cwd()): string | null {
  const candidates = configured ? [configured] : [resolve(cwd, '..', '..'), resolve(safeRealpath(cwd), '..', '..', '..')];
  return candidates.find(isAppHome) ?? null;
}

function safeRealpath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

export interface InstallLaunch {
  /** `<installation>/bin/ssh-entry.sh`. */
  entry: string;
  /** Étiquette de la version, par exemple `v0.8.1`. */
  tag: string;
  /** Archive vérifiée. */
  archive: string;
  /** Journal de l'installation (sortie du script, puis `__FIN__ <code>`). */
  log: string;
}

export type InstallLauncher = (launch: InstallLaunch) => Promise<void>;

/** Marque de fin écrite dans le journal par le lanceur, suivie du code de sortie du script. */
export const END_MARKER = '__FIN__';

/**
 * Lance l'installation dans une unité systemd à part (`systemd-run --user`) : elle survit au
 * redémarrage du service, que l'installation provoque. Le script reçoit l'archive sur son entrée
 * standard, comme lors d'un déploiement par SSH.
 */
export const systemdInstallLauncher: InstallLauncher = async ({ entry, tag, archive, log }) => {
  const unit = `jellyfin-stat-update-${tag.replace(/[^A-Za-z0-9]/g, '-')}-${Date.now()}`;
  const script = `"$0" "deploy $1" < "$2" > "$3" 2>&1; echo "${END_MARKER} $?" >> "$3"`;
  await execFileAsync('systemd-run', ['--user', `--unit=${unit}`, '--collect', '--quiet', '/bin/bash', '-c', script, entry, tag, archive, log], {
    timeout: 30_000,
  });
};
