import { z } from 'zod';
import type { Logger } from '../../lib/logger.js';
import type { SettingsRepository } from '../../repositories/settings.repository.js';
import { addDays, addMonthsToMonthStart, localParts, localToday, zonedTimeToUtc } from '../stats/local-time.js';

/**
 * Réglages des sauvegardes (`app_settings`, clé `backup`) : fréquence et nombre de sauvegardes
 * conservées. L'heure se règle comme celle des autres tâches quotidiennes (`sync_jobs.daily_hour`).
 */

export const BACKUP_SETTINGS_KEY = 'backup';
export const BACKUP_FREQUENCIES = ['daily', 'weekly', 'monthly'] as const;
export type BackupFrequency = (typeof BACKUP_FREQUENCIES)[number];

export interface BackupSettings {
  /** `daily` : chaque nuit ; `weekly` : chaque lundi ; `monthly` : le 1er de chaque mois. */
  frequency: BackupFrequency;
  /** Nombre de sauvegardes conservées par format (SQL, JSONL) ; les plus anciennes sont supprimées. */
  retention: number;
}

export const DEFAULT_BACKUP_SETTINGS: Readonly<BackupSettings> = { frequency: 'daily', retention: 5 };
/** Heure locale par défaut de la sauvegarde, avant la reconstruction des statistiques (4 h). */
export const BACKUP_HOUR = 3;

export const backupSettingsSchema = z.object({
  frequency: z.enum(BACKUP_FREQUENCIES),
  retention: z.number().int().min(1).max(60),
});

export class BackupSettingsService {
  constructor(
    private readonly settings: SettingsRepository,
    private readonly logger: Logger,
  ) {}

  async get(): Promise<BackupSettings> {
    const stored = await this.settings.get(BACKUP_SETTINGS_KEY);
    if (stored === undefined) return { ...DEFAULT_BACKUP_SETTINGS };
    const parsed = backupSettingsSchema.safeParse(stored);
    if (parsed.success) return parsed.data;
    this.logger.warn('réglages des sauvegardes illisibles : valeurs par défaut utilisées');
    return { ...DEFAULT_BACKUP_SETTINGS };
  }

  /** Enregistre les valeurs fournies (les autres sont conservées) ; `changed` est faux si rien ne change. */
  async update(input: Partial<BackupSettings>): Promise<{ settings: BackupSettings; changed: boolean; frequencyChanged: boolean }> {
    const current = await this.get();
    const settings = backupSettingsSchema.parse({ ...current, ...input });
    const changed = settings.frequency !== current.frequency || settings.retention !== current.retention;
    if (changed) await this.settings.set(BACKUP_SETTINGS_KEY, settings);
    return { settings, changed, frequencyChanged: settings.frequency !== current.frequency };
  }
}

/**
 * Prochaine sauvegarde strictement après `after`, à `hour` heures (heure locale du fuseau) :
 * chaque jour, chaque lundi, ou le 1er de chaque mois.
 */
export function nextBackupTime(after: Date, hour: number, frequency: BackupFrequency, timeZone: string): Date {
  let date = localToday(after, timeZone);
  if (frequency === 'monthly') {
    // 1er du mois en cours, sinon du mois suivant.
    date = addMonthsToMonthStart(date, 0);
    const candidate = zonedTimeToUtc(date, hour, timeZone);
    return candidate.getTime() > after.getTime() ? candidate : zonedTimeToUtc(addMonthsToMonthStart(date, 1), hour, timeZone);
  }
  for (let i = 0; i < 8; i += 1) {
    const candidate = zonedTimeToUtc(date, hour, timeZone);
    const monday = localParts(candidate, timeZone).dow === 1;
    if (candidate.getTime() > after.getTime() && (frequency === 'daily' || monday)) return candidate;
    date = addDays(date, 1);
  }
  throw new Error('prochaine sauvegarde incalculable');
}
