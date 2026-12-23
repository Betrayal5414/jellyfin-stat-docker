import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { createLogger } from '../../../src/lib/logger.js';
import type { SettingsRepository } from '../../../src/repositories/settings.repository.js';
import { DEFAULT_STATS_SETTINGS, StatsSettingsService } from '../../../src/services/stats/stats-settings.js';

/** Dépôt de paramètres en mémoire. */
function memoryRepository(initial: Record<string, unknown> = {}) {
  const values = new Map(Object.entries(initial));
  const repository = {
    get: async (key: string) => values.get(key),
    set: async (key: string, value: unknown) => {
      values.set(key, structuredClone(value));
    },
  } as unknown as SettingsRepository;
  return { repository, values };
}

const logger = createLogger({ level: 'silent', appEnv: 'test' });

describe('paramètres statistiques', () => {
  it('renvoie les valeurs par défaut validées (30 s, 90 % ou 10 min restantes, 4 h, reprise à 5 % sous 30 jours, date de fin, Europe/Paris)', async () => {
    const service = new StatsSettingsService(memoryRepository().repository, logger);
    const defaults = { minPlaySeconds: 30, completionPercent: 90, completionRemainingMinutes: 10, resumeWindowHours: 4, resumeMinPercent: 5, resumeMaxDays: 30, watchDate: 'end', timezone: 'Europe/Paris' };
    expect(await service.get()).toEqual({ ...defaults, version: 1 });
    expect(DEFAULT_STATS_SETTINGS).toEqual(defaults);
  });

  it('complète les réglages enregistrés avant la reprise par position et le temps restant, sans changer la version', async () => {
    const stored = { minPlaySeconds: 300, completionPercent: 85, resumeWindowHours: 4, timezone: 'Europe/Paris', version: 7 };
    const service = new StatsSettingsService(memoryRepository({ stats: stored }).repository, logger);
    expect(await service.get()).toEqual({ ...stored, completionRemainingMinutes: 10, resumeMinPercent: 5, resumeMaxDays: 30, watchDate: 'end' });
  });

  it('ne touche pas aux réglages de reprise par position absents d’une modification', async () => {
    const { repository } = memoryRepository({ stats: { ...DEFAULT_STATS_SETTINGS, resumeMinPercent: 8, resumeMaxDays: 10, version: 3 } });
    const service = new StatsSettingsService(repository, logger);
    const { settings } = await service.update({ completionPercent: 95 });
    expect(settings).toMatchObject({ resumeMinPercent: 8, resumeMaxDays: 10, completionPercent: 95, version: 4 });
  });

  it('incrémente la version à chaque modification, et seulement si une valeur change', async () => {
    const { repository, values } = memoryRepository();
    const service = new StatsSettingsService(repository, logger);

    const first = await service.update({ completionPercent: 95 });
    expect(first).toEqual({ changed: true, settings: { ...DEFAULT_STATS_SETTINGS, completionPercent: 95, version: 2 } });
    expect(values.get('stats')).toEqual(first.settings);

    const same = await service.update({ completionPercent: 95, timezone: 'Europe/Paris' });
    expect(same.changed).toBe(false);
    expect(same.settings.version).toBe(2);

    const second = await service.update({ timezone: 'UTC' });
    expect(second.settings).toMatchObject({ completionPercent: 95, timezone: 'UTC', version: 3 });
  });

  it('refuse les valeurs hors bornes et les fuseaux inconnus, sans rien enregistrer', async () => {
    const { repository, values } = memoryRepository();
    const service = new StatsSettingsService(repository, logger);
    for (const input of [
      { minPlaySeconds: -1 },
      { minPlaySeconds: 3_601 },
      { minPlaySeconds: 1.5 },
      { completionPercent: 0 },
      { completionPercent: 101 },
      { completionRemainingMinutes: -1 },
      { completionRemainingMinutes: 31 },
      { completionRemainingMinutes: 1.5 },
      { watchDate: 'milieu' as never },
      { resumeWindowHours: 169 },
      { resumeMinPercent: 0 },
      { resumeMinPercent: 51 },
      { resumeMaxDays: -1 },
      { resumeMaxDays: 366 },
      { resumeMaxDays: 1.5 },
      { timezone: 'Europe/Lyon' },
    ]) {
      await expect(service.update(input)).rejects.toBeInstanceOf(ZodError);
    }
    expect(values.size).toBe(0);
  });

  it('repart des valeurs par défaut si la valeur enregistrée est abîmée, en gardant la version', async () => {
    const service = new StatsSettingsService(memoryRepository({ stats: { minPlaySeconds: 'trente', version: 7 } }).repository, logger);
    expect(await service.get()).toEqual({ ...DEFAULT_STATS_SETTINGS, version: 7 });
  });
});
