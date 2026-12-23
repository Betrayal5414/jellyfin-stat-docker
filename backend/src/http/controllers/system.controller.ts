import type { HealthResponse, SystemInfoResponse } from '@contracts';
import type { Request, Response } from 'express';
import type { AppConfig } from '../../config/env.js';
import { pingDatabase, type Db } from '../../db/database.js';
import type { Logger } from '../../lib/logger.js';
import type { SystemRepository } from '../../repositories/system.repository.js';
import { APP_VERSION } from '../../version.js';

export class SystemController {
  constructor(
    private readonly config: AppConfig,
    private readonly db: Db,
    private readonly system: SystemRepository,
    private readonly logger: Logger,
  ) {}

  /** Public et minimal : ne révèle rien de la configuration. */
  health = (_req: Request, res: Response): void => {
    const body: HealthResponse = { status: 'ok' };
    res.json(body);
  };

  info = async (_req: Request, res: Response): Promise<void> => {
    const reachable = await pingDatabase(this.db);
    const overview = reachable
      ? await this.system.overview().catch((error: unknown) => {
          this.logger.warn({ err: error }, 'informations sur la base indisponibles');
          return null;
        })
      : null;
    const uptimeSeconds = Math.floor(process.uptime());
    const body: SystemInfoResponse = {
      version: APP_VERSION,
      environment: this.config.appEnv,
      dataSource: this.config.dataSource,
      nodeVersion: process.version,
      uptimeSeconds,
      startedAt: new Date(Date.now() - uptimeSeconds * 1000).toISOString(),
      database: { reachable, version: overview?.version ?? null, sizeBytes: overview?.sizeBytes ?? null },
      counts: overview?.counts ?? null,
    };
    res.json(body);
  };
}
