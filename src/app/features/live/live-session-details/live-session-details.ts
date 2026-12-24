import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import type { LiveSessionDto } from '@contracts';
import { Tag } from '@openng/optimus-ui/tag';
import { formatBitrate, transcodeReasonLabel } from '../../../shared/pipes/format';
import { convertedAudio, convertedVideo, liveDevice, streamParts } from '../live-format';

/**
 * Détail d'une lecture en cours (ligne dépliée du tableau ou de la liste) : une rangée de pastilles par thème
 * (session, vidéo, audio, sous-titres, transcodage). Les pistes converties sont en orange.
 */
@Component({
  selector: 'app-live-session-details',
  imports: [DatePipe, Tag],
  templateUrl: './live-session-details.html',
  styleUrl: './live-session-details.css',
})
export class LiveSessionDetails {
  protected videoConvertedLabel(format: string): string {
    return $localize`Convertie en ${format}:format:`;
  }

  protected audioConvertedLabel(format: string): string {
    return $localize`Converti en ${format}:format:`;
  }

  readonly session = input.required<LiveSessionDto>();

  /** Pastilles orange de la même taille que les grises (et que celles de la fiche « Fichier »). */
  protected readonly tagTokens = { root: { fontSize: '0.875rem', fontWeight: '600', padding: '0.125rem 0.625rem' } };

  protected readonly device = computed(() => liveDevice(this.session(), true));
  protected readonly video = computed(() => this.session().streams.video);
  protected readonly videoConverted = computed(() => convertedVideo(this.session().transcoding));
  protected readonly audio = computed(() => streamParts(this.session().streams.audio));
  protected readonly audioConverted = computed(() => convertedAudio(this.session().transcoding));
  protected readonly subtitles = computed(() => streamParts(this.session().streams.subtitle));
  protected readonly transcoding = computed(() => {
    const t = this.session().transcoding;
    if (!t) return null;
    const pills = [
      t.container ? $localize`Envoyé en ${t.container.toUpperCase()}:container:` : null,
      t.bitrate ? formatBitrate(t.bitrate) : null,
      t.hardwareAcceleration && t.hardwareAcceleration !== 'none' ? $localize`Accélération ${t.hardwareAcceleration}:acceleration:` : null,
    ].filter((pill): pill is string => !!pill);
    return { pills, reasons: t.reasons.map(transcodeReasonLabel) };
  });
}
