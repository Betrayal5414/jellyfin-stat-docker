import type { JellyfinSettingsResponse, JellyfinTestResponse } from '@contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { JellyfinConnection } from '../../integrations/jellyfin/http-client.js';
import type { MediaServerClient } from '../../integrations/media-server.js';
import type { Logger } from '../../lib/logger.js';
import { testJellyfinConnection } from '../../services/settings/jellyfin-connection-tester.js';
import {
  JellyfinConnectionError,
  type JellyfinConnectionService,
} from '../../services/settings/jellyfin-connection.js';
import { HttpError } from '../http-error.js';

const httpUrl = z
  .url({ protocol: /^https?$/, error: 'http(s) URL expected, e.g. https://server/jellyfin' })
  .transform((url) => url.replace(/\/+$/, ''));

/** Clé API Jellyfin : jeton sans espace (32 caractères hexadécimaux en pratique). */
const apiKey = z.string().trim().min(16).max(256).regex(/^\S+$/, 'the API key must not contain spaces');

const updateSchema = z.object({ url: httpUrl, apiKey: apiKey.optional() });
const testSchema = z.object({ url: httpUrl.optional(), apiKey: apiKey.optional() }).optional();

function toHttpError(error: JellyfinConnectionError): HttpError {
  switch (error.code) {
    case 'JELLYFIN_API_KEY_MISSING':
      return new HttpError(400, 'JELLYFIN_API_KEY_MISSING', error.key);
    case 'JELLYFIN_API_KEY_UNREADABLE':
      return new HttpError(409, 'JELLYFIN_API_KEY_UNREADABLE', error.key);
    case 'JELLYFIN_NOT_CONFIGURED':
      return new HttpError(409, 'JELLYFIN_NOT_CONFIGURED', error.key);
  }
}

export class SettingsController {
  constructor(
    private readonly connection: JellyfinConnectionService,
    private readonly createJellyfinClient: (connection: JellyfinConnection) => MediaServerClient,
    private readonly logger: Logger,
    /** Appelé après un changement de connexion (le suivi en temps réel repart avec la nouvelle). */
    private readonly onConnectionChanged: () => Promise<void> = async () => undefined,
  ) {}

  getJellyfin = async (_req: Request, res: Response): Promise<void> => {
    const body: JellyfinSettingsResponse = await this.connection.describe();
    res.json(body);
  };

  updateJellyfin = async (req: Request, res: Response): Promise<void> => {
    const input = updateSchema.parse(req.body);
    try {
      await this.connection.save(input.apiKey === undefined ? { url: input.url } : { url: input.url, apiKey: input.apiKey });
    } catch (error) {
      throw error instanceof JellyfinConnectionError ? toHttpError(error) : error;
    }
    this.logger.info({ url: input.url, apiKeyChanged: input.apiKey !== undefined }, 'Jellyfin connection saved');
    this.onConnectionChanged().catch((error: unknown) =>
      this.logger.error({ err: error }, 'restarting real-time tracking failed'),
    );
    const body: JellyfinSettingsResponse = await this.connection.describe();
    res.json(body);
  };

  testJellyfin = async (req: Request, res: Response): Promise<void> => {
    const input = testSchema.parse(req.body ?? undefined) ?? {};
    let target: JellyfinConnection;
    try {
      if (input.url !== undefined && input.apiKey !== undefined) {
        target = { url: input.url, apiKey: input.apiKey };
      } else {
        const stored = await this.connection.getConnection();
        target = { url: input.url ?? stored.url, apiKey: input.apiKey ?? stored.apiKey };
      }
    } catch (error) {
      if (!(error instanceof JellyfinConnectionError)) throw error;
      const body: JellyfinTestResponse = { ok: false, error: { code: error.code, message: error.message } };
      res.json(body);
      return;
    }
    const body = await testJellyfinConnection(target, this.createJellyfinClient);
    this.logger.info({ url: target.url, ok: body.ok }, 'Jellyfin connection test');
    res.json(body);
  };
}
