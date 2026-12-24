import type { Readable } from 'node:stream';
import type { Logger } from '../../lib/logger.js';
import type { SettingsRepository } from '../../repositories/settings.repository.js';
import { STATS_SETTINGS_KEY } from '../stats/stats-settings.js';
import type { BackupService } from './backup-service.js';
import type { RestoreService, RestoreStatus } from './restore-service.js';
import { MessageError } from '../../lib/message-error.js';

/** Paramètre `app_settings` : la reprise d'un historique est encore proposée par l'assistant. */
export const HISTORY_IMPORT_SETTING = 'setup.historyImport';

/**
 * Paramètres (`app_settings`) repris de l'autre installation : les réglages des statistiques. Tous
 * les autres restent ceux de ce serveur (connexion Jellyfin, sauvegardes, mises à jour…).
 * L'état des synchronisations (`sync_state`) vient entièrement du fichier, dont le curseur du journal
 * d'activité : les lectures faites sur Jellyfin depuis la sauvegarde sont alors rattrapées.
 */
export const IMPORTED_SETTING_KEYS: readonly string[] = [STATS_SETTINGS_KEY];

/**
 * Marque « reprise proposée » : posée à la création du compte, retirée quand l'utilisateur passe
 * l'étape ou quand la reprise réussit. Une installation existante n'a pas cette marque : la reprise
 * n'y est jamais possible.
 */
export class HistoryImportFlag {
  constructor(private readonly settings: Pick<SettingsRepository, 'get' | 'set' | 'delete'>) {}

  async offer(): Promise<void> {
    await this.settings.set(HISTORY_IMPORT_SETTING, 'pending');
  }

  async pending(): Promise<boolean> {
    return (await this.settings.get(HISTORY_IMPORT_SETTING)) === 'pending';
  }

  async clear(): Promise<void> {
    await this.settings.delete(HISTORY_IMPORT_SETTING);
  }
}

/** Reprise refusée avant tout changement. */
export class HistoryImportUnavailableError extends MessageError {}

export interface HistoryImportServiceDependencies {
  flag: HistoryImportFlag;
  backups: Pick<BackupService, 'receiveSql' | 'remove' | 'databaseName'>;
  restore: Pick<RestoreService, 'start' | 'active' | 'status'>;
  logger: Logger;
}

/**
 * Reprise de l'historique d'une autre installation (dernière étape de l'assistant de premier
 * lancement) : la sauvegarde SQL envoyée rejoint la liste des sauvegardes, puis elle est restaurée
 * en gardant le compte, les sessions et les paramètres de ce serveur (`keepLocalState`). Son
 * avancement se lit comme celui d'une restauration (`GET /maintenance`).
 */
export class HistoryImportService {
  constructor(private readonly deps: HistoryImportServiceDependencies) {}

  pending(): Promise<boolean> {
    return this.deps.flag.pending();
  }

  /** L'utilisateur commence à zéro : l'étape n'est plus proposée. */
  async skip(): Promise<void> {
    await this.deps.flag.clear();
  }

  /** Reprise en cours ou dernière reprise (ou restauration) depuis le démarrage. */
  status(): RestoreStatus | null {
    return this.deps.restore.status();
  }

  /**
   * Reçoit le fichier et lance la reprise en arrière-plan. Un fichier refusé (pas une sauvegarde de
   * Jellyfin Stat, version plus récente…) est retiré de la liste ; l'erreur est relancée.
   */
  async start(body: Readable): Promise<void> {
    if (!(await this.deps.flag.pending())) {
      throw new HistoryImportUnavailableError('historyImport.firstLaunchOnly');
    }
    if (this.deps.restore.active) throw new HistoryImportUnavailableError('historyImport.busy');
    const { backups, flag } = this.deps;
    const id = await backups.receiveSql(body);
    try {
      await this.deps.restore.start(id, backups.databaseName, { keepLocalState: true, onSucceeded: () => flag.clear() });
    } catch (error) {
      await backups.remove(id);
      throw error;
    }
    this.deps.logger.warn({ backup: id }, 'history import from another installation started');
  }
}
