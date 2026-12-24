import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { UserListEntryDto, UserListResponse } from '@contracts';
import { TableModule } from '@openng/optimus-ui/table';
import { apiUrl } from '../../../core/api/api';
import { periodParams } from '../../../core/api/stats-query';
import { stackedLayout } from '../../../core/responsive/media-query';
import type { PeriodRange } from '../../../interfaces/period-range';
import { DurationPipe, RelativeTimePipe } from '../../../shared/pipes/format.pipes';
import { LibraryPicker, readStoredLibrary } from '../../../shared/ui/library-picker/library-picker';
import { PeriodPicker, initialPeriod } from '../../../shared/ui/period-picker/period-picker';
import { UserAvatar } from '../../../shared/ui/user-avatar/user-avatar';
import { UserCards } from '../user-cards/user-cards';
import { UserTags } from '../user-tags/user-tags';
import {Card} from "@openng/optimus-ui/card";
import { countLabel } from '../../../core/i18n/plural';
import { formatCount } from '../../../shared/pipes/format';

/** Période choisie sur la liste et sur la fiche d'un utilisateur (partagée : la fiche reprend celle de la liste). */
export const USERS_PERIOD_KEY = 'jfs-users-period';
/** Bibliothèque choisie sur la liste et sur la fiche d'un utilisateur. */
export const USERS_LIBRARY_KEY = 'jfs-users-library';

const plural = (count: number, one: string, many: string) => countLabel(count, { one, other: many });

/**
 * Page « Utilisateurs » : tous les comptes connus avec leurs chiffres sur la période (p-table trié
 * dans le navigateur : la liste est complète et courte). Le tri par colonne sert de classement ; le
 * rang affiché suit le nombre de visionnages quand la liste est triée ainsi, le temps sinon. Sur
 * téléphone et tablette, une fiche par utilisateur (`app-user-cards`) remplace le tableau.
 */
@Component({
  selector: 'app-users-page',
    imports: [DatePipe, DurationPipe, RelativeTimePipe, RouterLink, TableModule, LibraryPicker, PeriodPicker, UserAvatar, UserCards, UserTags, Card],
  templateUrl: './users-page.html',
  styleUrl: './users-page.css',
})
export class UsersPage {
  protected readonly count = formatCount;
  protected readonly text = { byWatches: $localize`par nombre de visionnages`, byTime: $localize`par temps de visionnage` };

  protected readonly periodKey = USERS_PERIOD_KEY;
  protected readonly libraryKey = USERS_LIBRARY_KEY;
  protected readonly period = signal<PeriodRange>(initialPeriod(USERS_PERIOD_KEY));
  protected readonly library = signal<string | null>(readStoredLibrary(USERS_LIBRARY_KEY));
  protected readonly stacked = stackedLayout();
  /** Colonne de tri du tableau (le rang affiché en dépend). */
  protected readonly sortField = signal<string>('totalPlayMs');

  protected readonly users = httpResource<UserListResponse>(() => {
    const library = this.library();
    return { url: apiUrl('users'), params: { ...periodParams(this.period()), ...(library === null ? {} : { libraryId: library }) } };
  });

  protected readonly rows = computed(() => (this.users.hasValue() ? this.users.value().items : []));
  protected readonly rankByPlays = computed(() => this.sortField() === 'watchCount');
  protected readonly summary = computed(() => {
    if (!this.users.hasValue()) return $localize`Chargement des utilisateurs…`;
    const { items, activeUserCount } = this.users.value();
    if (items.length === 0) return $localize`Aucun utilisateur connu`;
    const users = plural(items.length, $localize`utilisateur`, $localize`utilisateurs`);
    const active = plural(activeUserCount, $localize`actif`, $localize`actifs`);
    return $localize`${users}:users:, dont ${active}:active: sur la période`;
  });

  protected rank(entry: UserListEntryDto): number | null {
    return this.rankByPlays() ? entry.rank.plays : entry.rank.duration;
  }

  protected onSort(event: { field?: string }): void {
    if (event.field) this.sortField.set(event.field);
  }
}
