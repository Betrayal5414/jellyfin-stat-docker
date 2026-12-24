import { Component, computed, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { UserListEntryDto } from '@contracts';
import { Card } from '@openng/optimus-ui/card';
import { Select } from '@openng/optimus-ui/select';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import type { UserSort } from '../../../interfaces/user-sort';
import { formatDuration } from '../../../shared/pipes/format';
import { RelativeTimePipe } from '../../../shared/pipes/format.pipes';
import { UserAvatar } from '../../../shared/ui/user-avatar/user-avatar';
import { UserTags } from '../user-tags/user-tags';
import { activeLocale } from '../../../core/i18n/active-language';

const count = (value: number) => value.toLocaleString(activeLocale());

/** Chiffres d'une fiche, dans l'ordre des colonnes du tableau. */
const FIGURES: { key: UserSort; label: string; value: (entry: UserListEntryDto) => string }[] = [
  { key: 'totalPlayMs', label: $localize`Temps`, value: (entry) => formatDuration(entry.totalPlayMs) },
  { key: 'watchCount', label: $localize`Visionnages`, value: (entry) => count(entry.watchCount) },
  { key: 'completedCount', label: $localize`Terminés`, value: (entry) => count(entry.completedCount) },
  { key: 'itemCount', label: $localize`Médias`, value: (entry) => count(entry.itemCount) },
];

/** Utilisateurs triés : nom par ordre alphabétique, le reste du plus grand (ou plus récent) au plus petit. */
export function sortUsers(rows: readonly UserListEntryDto[], sort: UserSort): UserListEntryDto[] {
  const byName = (a: UserListEntryDto, b: UserListEntryDto) => a.user.name.localeCompare(b.user.name, activeLocale());
  if (sort === 'name') return [...rows].sort(byName);
  const value = (entry: UserListEntryDto) => (sort === 'lastWatchedAt' ? (entry.lastWatchedAt ? Date.parse(entry.lastWatchedAt) : -1) : entry[sort]);
  return [...rows].sort((a, b) => value(b) - value(a) || byName(a, b));
}

/**
 * Utilisateurs sur téléphone et tablette : une fiche par utilisateur, avec les mêmes chiffres que le tableau, et une
 * liste de tri à la place des en-têtes de colonnes. Toucher une fiche ouvre celle de l'utilisateur. Comme
 * dans le tableau, le rang suit le nombre de visionnages s'il sert de tri, le temps sinon.
 */
@Component({
  selector: 'app-user-cards',
  imports: [FormsModule, RouterLink, Card, Select, Skeleton, RelativeTimePipe, UserAvatar, UserTags],
  templateUrl: './user-cards.html',
  styleUrl: './user-cards.css',
})
export class UserCards {
  readonly rows = input.required<readonly UserListEntryDto[]>();
  readonly loading = input(false);
  readonly sort = signal<UserSort>('totalPlayMs');

  protected readonly sortOptions: { label: string; value: UserSort }[] = [
    ...FIGURES.map(({ key, label }) => ({ label, value: key })),
    { label: $localize`Dernière lecture`, value: 'lastWatchedAt' },
    { label: $localize`Nom`, value: 'name' },
  ];
  protected readonly figures = FIGURES;
  protected readonly sorted = computed(() => sortUsers(this.rows(), this.sort()));

  protected rank(entry: UserListEntryDto): number | null {
    return this.sort() === 'watchCount' ? entry.rank.plays : entry.rank.duration;
  }
}
