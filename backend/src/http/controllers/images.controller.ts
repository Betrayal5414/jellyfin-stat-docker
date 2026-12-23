import type { Request, Response } from 'express';
import { z } from 'zod';
import { JellyfinApiError } from '../../integrations/jellyfin/http-client.js';
import { MEDIA_IMAGE_TYPES, type MediaImageRequest, type MediaServerClient } from '../../integrations/media-server.js';
import { JellyfinConnectionError } from '../../services/settings/jellyfin-connection.js';
import { HttpError } from '../http-error.js';

const jellyfinId = z.string().regex(/^[0-9a-f]{32}$/, 'identifiant Jellyfin attendu (32 caractères hexadécimaux)');
const querySchema = z.object({
  tag: z.string().regex(/^[A-Za-z0-9]{1,64}$/, 'version d’image invalide').optional(),
  width: z.coerce.number().int().min(16).max(4000).optional(),
});

/** Largeurs servies : une largeur demandée est arrondie à la valeur supérieure (meilleur cache). */
export const IMAGE_WIDTHS = [80, 160, 240, 320, 480, 640, 960, 1280, 1920] as const;
export const snapWidth = (width: number) => IMAGE_WIDTHS.find((step) => step >= width) ?? IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1];

/** Formats relayés. Le SVG est refusé : il peut contenir du script. */
const ALLOWED_TYPES = /^image\/(jpeg|png|webp|gif|avif|bmp)$/;
const ONE_YEAR = 31_536_000;

/**
 * Relais des images Jellyfin (affiches, fonds, photos de profil). Les images ne sont pas stockées :
 * le navigateur les garde en cache (un an quand la version `tag` est fournie, car elle change avec
 * l'image ; une heure sinon). Accès réservé aux utilisateurs connectés, comme toute l'API.
 */
export class ImagesController {
  constructor(private readonly getMediaServer: () => Promise<MediaServerClient>) {}

  item = async (req: Request, res: Response): Promise<void> => {
    const query = querySchema.parse(req.query);
    await this.send(res, {
      kind: 'item',
      id: jellyfinId.parse(req.params['id']),
      type: z.enum(MEDIA_IMAGE_TYPES).parse(req.params['type']),
      ...(query.tag ? { tag: query.tag } : {}),
      ...(query.width ? { maxWidth: snapWidth(query.width) } : {}),
    });
  };

  user = async (req: Request, res: Response): Promise<void> => {
    const query = querySchema.parse(req.query);
    await this.send(res, { kind: 'user', id: jellyfinId.parse(req.params['id']), type: 'Primary', ...(query.tag ? { tag: query.tag } : {}) });
  };

  private async send(res: Response, request: MediaImageRequest): Promise<void> {
    let image;
    try {
      image = await (await this.getMediaServer()).getImage(request);
    } catch (error) {
      if (error instanceof JellyfinConnectionError) {
        throw new HttpError(503, 'JELLYFIN_NOT_CONFIGURED', 'Le serveur Jellyfin n’est pas configuré.');
      }
      if (error instanceof JellyfinApiError) {
        throw new HttpError(503, 'JELLYFIN_UNAVAILABLE', 'Image indisponible : Jellyfin ne répond pas correctement.');
      }
      throw error;
    }
    if (!image || !ALLOWED_TYPES.test(image.contentType.split(';')[0]?.trim().toLowerCase() ?? '')) {
      throw new HttpError(404, 'NOT_FOUND', 'Image introuvable.');
    }
    res.setHeader('Content-Type', image.contentType);
    res.setHeader('Content-Length', String(image.data.length));
    res.setHeader('Cache-Control', request.tag ? `private, max-age=${ONE_YEAR}, immutable` : 'private, max-age=3600');
    res.status(200).end(image.data);
  }
}
