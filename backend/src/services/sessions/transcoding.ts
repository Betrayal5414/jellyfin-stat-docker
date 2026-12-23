import type { TranscodingDto } from '@contracts';
import { z } from 'zod';

/**
 * Détail d'un transcodage (Jellyfin `TranscodingInfo`), commun au direct et à l'historique (colonne
 * `playback_sessions.transcode_info`). Lu avec tolérance : un champ absent vaut null, un format
 * inattendu donne null.
 */

const nullableString = z.string().nullish();
const nullableNumber = z.number().nullish();
const orNull = <T>(value: T | null | undefined): T | null => value ?? null;

/** Format vérifié sur les 777 lectures transcodées de l'export Jellystat (Jellyfin 10.10 à 12.4). */
const transcodingSchema = z.object({
  VideoCodec: nullableString,
  AudioCodec: nullableString,
  Container: nullableString,
  Bitrate: nullableNumber,
  Width: nullableNumber,
  Height: nullableNumber,
  AudioChannels: nullableNumber,
  IsVideoDirect: z.boolean().nullish(),
  IsAudioDirect: z.boolean().nullish(),
  HardwareAccelerationType: nullableString,
  TranscodeReasons: z.array(z.string()).nullish(),
});

/** `TranscodingInfo` déjà décodé (objet JSON) ; `null` s'il est absent ou mal formé. */
export function parseTranscoding(value: unknown): TranscodingDto | null {
  if (value === null || value === undefined) return null;
  const parsed = transcodingSchema.safeParse(value);
  if (!parsed.success) return null;
  const info = parsed.data;
  return {
    videoCodec: orNull(info.VideoCodec),
    audioCodec: orNull(info.AudioCodec),
    container: orNull(info.Container),
    bitrate: orNull(info.Bitrate),
    width: orNull(info.Width),
    height: orNull(info.Height),
    audioChannels: orNull(info.AudioChannels),
    isVideoDirect: orNull(info.IsVideoDirect),
    isAudioDirect: orNull(info.IsAudioDirect),
    hardwareAcceleration: orNull(info.HardwareAccelerationType),
    reasons: info.TranscodeReasons ?? [],
  };
}

/** Détail enregistré en base (texte JSON de `transcode_info`) ; `null` s'il est absent ou illisible. */
export function parseStoredTranscoding(json: string | null): TranscodingDto | null {
  if (json === null) return null;
  try {
    return parseTranscoding(JSON.parse(json) as unknown);
  } catch {
    return null;
  }
}
