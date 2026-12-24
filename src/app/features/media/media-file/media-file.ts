import { Component, computed, input } from '@angular/core';
import type { MediaFileDto, MediaStreamDto } from '@contracts';
import { Tag } from '@openng/optimus-ui/tag';
import { codecLabel, formatBitrate, formatBytes, rangeLabel, resolutionLabel } from '../../../shared/pipes/format';

/** Pastille des caractéristiques du fichier ; `accent` pour la résolution et le codec vidéo. */
export interface FileBadge {
  label: string;
  value: string;
  accent: boolean;
}

/**
 * Titre d'une piste sans les mentions affichées à part en étiquettes : Jellyfin écrit parfois
 * « … - Par défaut » ou « … - Externe » dans le libellé.
 */
export function trackTitle(stream: MediaStreamDto): string {
  const parts = stream.title.split(' - ').filter((part) => !/^(par défaut|default|externe|external)$/i.test(part.trim()));
  return parts.length > 0 ? parts.join(' - ') : stream.title;
}

const GROUPS: { type: string; label: string }[] = [
  { type: 'Video', label: $localize`Vidéo` },
  { type: 'Audio', label: 'Audio' },
  { type: 'Subtitle', label: $localize`Sous-titres` },
];

/**
 * Fichier d'un film ou d'un épisode : son nom en tête (jamais le chemin), l'essentiel en pastilles
 * (résolution, codec, plage dynamique, conteneur, définition, taille, débit), puis les pistes audio et
 * de sous-titres avec leur langue et leurs étiquettes « Par défaut » et « Externe ». Les
 * pistes vidéo ne sont listées que s'il y en a plusieurs (sinon les pastilles les décrivent).
 */
@Component({
  selector: 'app-media-file',
  imports: [Tag],
  templateUrl: './media-file.html',
  styleUrl: './media-file.css',
})
export class MediaFile {
  protected languageTitle(language: string): string {
    return $localize`Langue : ${language}:language:`;
  }

  readonly file = input.required<MediaFileDto>();

  /** Étiquettes compactes « Par défaut » et « Externe ». */
  protected readonly tagTokens = { root: { fontSize: '0.7rem', padding: '0 0.375rem' } };

  protected readonly badges = computed<FileBadge[]>(() => {
    const file = this.file();
    const videos = file.streams.filter((stream) => stream.type === 'Video');
    const video = videos.find((stream) => stream.isDefault) ?? videos[0];
    const badges: (FileBadge | null)[] = [
      this.badge($localize`Résolution`, resolutionLabel(file.width, file.height), true),
      this.badge($localize`Codec vidéo`, codecLabel(video?.codec ?? null), true),
      this.badge($localize`Plage dynamique`, rangeLabel(video?.videoRange ?? null)),
      this.badge($localize`Conteneur`, file.container?.toUpperCase() ?? null),
      this.badge($localize`Définition`, file.width && file.height ? `${file.width} × ${file.height}` : null),
      this.badge($localize`Taille`, file.sizeBytes ? formatBytes(file.sizeBytes) : null),
      this.badge($localize`Débit`, file.bitrate ? formatBitrate(file.bitrate) : null),
    ];
    return badges.filter((badge) => badge !== null);
  });

  protected readonly groups = computed(() =>
    GROUPS.map((group) => ({
      ...group,
      streams: this.file()
        .streams.filter((stream) => stream.type === group.type)
        .map((stream) => ({ ...stream, title: trackTitle(stream), language: stream.language?.toUpperCase() ?? null })),
    })).filter((group) => group.streams.length > (group.type === 'Video' ? 1 : 0)),
  );

  private badge(label: string, value: string | null, accent = false): FileBadge | null {
    return value ? { label, value, accent } : null;
  }
}
