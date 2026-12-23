import { z } from 'zod';
import type { Logger } from '../../lib/logger.js';
import type { SettingsRepository } from '../../repositories/settings.repository.js';
import { isValidTimeZone } from './local-time.js';

/**
 * Paramètres statistiques (`app_settings`, clé `stats`), modifiables à tout moment.
 * Ils ne s'appliquent qu'au calcul de `stat_watches` : les événements et les sessions ne sont
 * jamais filtrés ni modifiés. Chaque modification incrémente `version`, ce qui déclenche une
 * reconstruction complète des visionnages.
 */

export const STATS_SETTINGS_KEY = 'stats';

export interface StatsSettings {
  /** Durée jouée minimale d'un visionnage pour entrer dans les statistiques (secondes). */
  minPlaySeconds: number;
  /** Seuil de complétion à partir duquel un média est « terminé » (%). */
  completionPercent: number;
  /**
   * Générique : un média est aussi « terminé » s'il en reste au plus cette durée (minutes ;
   * 0 = règle désactivée), à condition d'en avoir vu au moins `REMAINING_RULE_MIN_COMPLETION`.
   */
  completionRemainingMinutes: number;
  /** Écart maximal entre deux sessions pour les regrouper en un seul visionnage (heures). */
  resumeWindowHours: number;
  /**
   * Reprise par position : au-delà de la fenêtre, une lecture qui démarre à au moins ce pourcentage
   * du média reprend le visionnage non terminé précédent (%). 5 % : seuil sous lequel Jellyfin ne
   * garde pas la position (`MinResumePct`).
   */
  resumeMinPercent: number;
  /** Délai maximal d'une reprise par position (jours ; 0 = pas de reprise par position). */
  resumeMaxDays: number;
  /**
   * Date d'un visionnage (jour, heure, période, historique) : fin de sa dernière lecture (un épisode
   * commencé lundi et fini mercredi compte mercredi), ou début de sa première.
   */
  watchDate: WatchDate;
  /** Fuseau horaire IANA des dates et heures locales (graphiques, carte de chaleur). */
  timezone: string;
}

export type WatchDate = 'start' | 'end';

export interface VersionedStatsSettings extends StatsSettings {
  /** Version des paramètres, recopiée dans chaque ligne de `stat_watches`. */
  version: number;
}

export const DEFAULT_STATS_SETTINGS: Readonly<StatsSettings> = {
  minPlaySeconds: 30,
  completionPercent: 90,
  completionRemainingMinutes: 10,
  resumeWindowHours: 4,
  resumeMinPercent: 5,
  resumeMaxDays: 30,
  watchDate: 'end',
  timezone: 'Europe/Paris',
};

export const statsSettingsSchema = z.object({
  minPlaySeconds: z.number().int().min(0).max(3_600),
  completionPercent: z.number().min(1).max(100),
  completionRemainingMinutes: z.number().int().min(0).max(30),
  resumeWindowHours: z.number().min(0).max(168),
  resumeMinPercent: z.number().min(1).max(50),
  resumeMaxDays: z.number().int().min(0).max(365),
  watchDate: z.enum(['start', 'end']),
  timezone: z.string().trim().refine(isValidTimeZone, 'fuseau horaire IANA inconnu (exemple : Europe/Paris)'),
});

// Réglages enregistrés avant l'ajout de la reprise par position ou du temps restant : valeurs par défaut.
const storedSchema = statsSettingsSchema.extend({
  completionRemainingMinutes: statsSettingsSchema.shape.completionRemainingMinutes.default(DEFAULT_STATS_SETTINGS.completionRemainingMinutes),
  resumeMinPercent: statsSettingsSchema.shape.resumeMinPercent.default(DEFAULT_STATS_SETTINGS.resumeMinPercent),
  resumeMaxDays: statsSettingsSchema.shape.resumeMaxDays.default(DEFAULT_STATS_SETTINGS.resumeMaxDays),
  watchDate: statsSettingsSchema.shape.watchDate.default(DEFAULT_STATS_SETTINGS.watchDate),
  version: z.number().int().min(1),
});

export class StatsSettingsService {
  constructor(
    private readonly settings: SettingsRepository,
    private readonly logger: Logger,
  ) {}

  async get(): Promise<VersionedStatsSettings> {
    const stored = await this.settings.get(STATS_SETTINGS_KEY);
    if (stored === undefined) return { ...DEFAULT_STATS_SETTINGS, version: 1 };
    const parsed = storedSchema.safeParse(stored);
    if (parsed.success) return parsed.data;
    // Valeur abîmée (modification manuelle de la base) : on repart des valeurs par défaut, sans bloquer.
    this.logger.warn({ issues: parsed.error.issues.map((issue) => issue.path.join('.')) }, 'paramètres statistiques illisibles : valeurs par défaut utilisées');
    const version = typeof stored === 'object' && stored !== null && 'version' in stored && typeof stored.version === 'number' ? stored.version : 1;
    return { ...DEFAULT_STATS_SETTINGS, version: Math.max(1, Math.trunc(version)) };
  }

  /**
   * Enregistre les valeurs fournies (les autres sont conservées).
   * `changed` est faux si rien ne change : la version n'augmente pas et rien n'est reconstruit.
   */
  async update(input: Partial<StatsSettings>): Promise<{ settings: VersionedStatsSettings; changed: boolean }> {
    const current = await this.get();
    const next = statsSettingsSchema.parse({ ...pickSettings(current), ...input });
    const changed = (Object.keys(next) as (keyof StatsSettings)[]).some((key) => next[key] !== current[key]);
    if (!changed) return { settings: current, changed: false };
    const settings: VersionedStatsSettings = { ...next, version: current.version + 1 };
    await this.settings.set(STATS_SETTINGS_KEY, settings);
    return { settings, changed: true };
  }

  /**
   * Augmente la version sans changer les valeurs : à utiliser quand une autre règle du calcul change
   * (exclusions). Les visionnages existants deviennent « anciens » et seront reconstruits.
   */
  async bumpVersion(): Promise<VersionedStatsSettings> {
    const current = await this.get();
    const settings: VersionedStatsSettings = { ...pickSettings(current), version: current.version + 1 };
    await this.settings.set(STATS_SETTINGS_KEY, settings);
    return settings;
  }
}

function pickSettings(value: StatsSettings): StatsSettings {
  return {
    minPlaySeconds: value.minPlaySeconds,
    completionPercent: value.completionPercent,
    completionRemainingMinutes: value.completionRemainingMinutes,
    resumeWindowHours: value.resumeWindowHours,
    resumeMinPercent: value.resumeMinPercent,
    resumeMaxDays: value.resumeMaxDays,
    watchDate: value.watchDate,
    timezone: value.timezone,
  };
}
