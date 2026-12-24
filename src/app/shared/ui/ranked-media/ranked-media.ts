import { Component, computed, input } from '@angular/core';
import type { TopMediaEntryDto } from '@contracts';
import { RouterLink } from '@angular/router';
import { DataView } from '@openng/optimus-ui/dataview';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { itemImageUrl } from '../../../core/api/stats-query';
import { DurationPipe } from '../../pipes/format.pipes';
import { mediaRoute } from '../../media-route';
import { Poster } from '../poster/poster';
import { countLabel } from '../../../core/i18n/plural';

/** Classement de médias (films ou séries) en p-dataview : rang, affiche, titre (lien vers la fiche), visionnages et temps. */
@Component({
  selector: 'app-ranked-media',
  imports: [DataView, Poster, RouterLink, Skeleton, DurationPipe],
  templateUrl: './ranked-media.html',
  styleUrl: './ranked-media.css',
})
export class RankedMedia {
  readonly items = input<readonly TopMediaEntryDto[]>([]);
  readonly loading = input(false);
  readonly emptyMessage = input($localize`Aucun visionnage sur cette période.`);

  /** Copie modifiable pour p-dataview (son entrée `value` n'accepte pas de tableau en lecture seule). */
  protected readonly rows = computed(() => [...this.items()]);
  protected readonly watchesLabel = (count: number) => countLabel(count, { one: $localize`visionnage`, other: $localize`visionnages` });

  protected route(entry: TopMediaEntryDto): string[] | null {
    return mediaRoute(entry.media);
  }

  protected imageUrl(entry: TopMediaEntryDto): string | null {
    return entry.media.isPlaceholder ? null : itemImageUrl(entry.media.id, entry.media.primaryImageTag, 96);
  }
}
