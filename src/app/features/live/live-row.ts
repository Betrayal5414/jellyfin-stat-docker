import type { LiveSessionDto } from '@contracts';
import { itemImageUrl } from '../../core/api/stats-query';
import type { LiveSessionRow } from '../../interfaces/live-session-row';
import { mediaRoute } from '../../shared/media-route';
import { playMethodLabel } from '../../shared/pipes/format';
import { liveDevice, livePercent, livePosition, liveSubtitle, liveTitle } from './live-format';

/** Mise en forme d'une lecture pour sa ligne (tableau, ou liste du téléphone et de la tablette). */
export function liveRow(session: LiveSessionDto): LiveSessionRow {
  const { item, series } = session;
  // Épisode : l'affiche de la série, plus parlante qu'une vignette.
  const image = series?.primaryImageTag
    ? { id: series.id, tag: series.primaryImageTag, blurhash: series.primaryBlurhash }
    : item.primaryImageTag
      ? { id: item.id, tag: item.primaryImageTag, blurhash: item.primaryBlurhash }
      : null;
  return {
    session,
    title: liveTitle(session),
    subtitle: liveSubtitle(session),
    mediaRoute: mediaRoute({ id: item.id, type: item.type, seriesId: series?.id ?? null }),
    posterSrc: image ? itemImageUrl(image.id, image.tag, 80) : null,
    posterBlurhash: image?.blurhash ?? null,
    device: liveDevice(session),
    isPaused: session.state === 'paused',
    percent: livePercent(session),
    position: livePosition(session),
    method: playMethodLabel(session.playMethod),
    isTranscoding: session.playMethod === 'Transcode',
  };
}
