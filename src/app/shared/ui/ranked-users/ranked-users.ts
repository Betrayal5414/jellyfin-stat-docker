import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { TopUserEntryDto } from '@contracts';
import { DataView } from '@openng/optimus-ui/dataview';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { DurationPipe, RelativeTimePipe } from '../../pipes/format.pipes';
import { UserAvatar } from '../user-avatar/user-avatar';
import { countLabel } from '../../../core/i18n/plural';

/** Classement d'utilisateurs en p-dataview : rang, photo, nom (lien vers la fiche), visionnages, temps et dernière lecture. */
@Component({
  selector: 'app-ranked-users',
  imports: [DataView, RouterLink, Skeleton, DurationPipe, RelativeTimePipe, UserAvatar],
  templateUrl: './ranked-users.html',
  styleUrl: './ranked-users.css',
})
export class RankedUsers {
  readonly items = input<readonly TopUserEntryDto[]>([]);
  readonly loading = input(false);
  readonly emptyMessage = input($localize`Aucun visionnage sur cette période.`);

  /** Copie modifiable pour p-dataview (son entrée `value` n'accepte pas de tableau en lecture seule). */
  protected readonly rows = computed(() => [...this.items()]);
  protected readonly watchesLabel = (count: number) => countLabel(count, { one: $localize`visionnage`, other: $localize`visionnages` });
}
