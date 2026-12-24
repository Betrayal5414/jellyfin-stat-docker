import { Component, computed, inject, input, linkedSignal, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { HistoryFiltersResponse } from '@contracts';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { InputText } from '@openng/optimus-ui/inputtext';
import { MultiSelect } from '@openng/optimus-ui/multiselect';
import { Select } from '@openng/optimus-ui/select';
import { ToggleSwitch } from '@openng/optimus-ui/toggleswitch';
import type { HistoryFilters } from '../../../interfaces/history-filters';
import type { HistorySort } from '../../../interfaces/history-table-state';
import { playMethodLabel } from '../../../shared/pipes/format';
import { LibraryPicker } from '../../../shared/ui/library-picker/library-picker';
import { UserAvatar } from '../../../shared/ui/user-avatar/user-avatar';
import { HistoryState, ROWS_PER_PAGE, defaultHistoryFilters } from '../history-state';

/** Tris proposés, sous la forme « colonne:sens » (une seule liste au lieu des en-têtes du tableau). */
const SORT_OPTIONS: { label: string; value: `${HistorySort}:${1 | -1}` }[] = [
  { label: $localize`Date, plus récent`, value: 'startedAt:-1' },
  { label: $localize`Date, plus ancien`, value: 'startedAt:1' },
  { label: $localize`Durée, plus long`, value: 'playDuration:-1' },
  { label: $localize`Durée, plus court`, value: 'playDuration:1' },
  { label: $localize`Utilisateur, de A à Z`, value: 'user:1' },
  { label: $localize`Utilisateur, de Z à A`, value: 'user:-1' },
  { label: $localize`Média, de A à Z`, value: 'item:1' },
  { label: $localize`Média, de Z à A`, value: 'item:-1' },
];

/**
 * Filtres et tri de l'historique sur téléphone et tablette, dans un panneau en bas de l'écran (p-dialog) : il
 * remplace les entonnoirs et les en-têtes du tableau. Comme eux, il travaille sur un brouillon :
 * « Appliquer » le transmet à `HistoryState`, fermer l'abandonne. « Tout effacer » garde le tri, le
 * nombre de lignes et la recherche, qui reste visible au-dessus de la liste.
 */
@Component({
  selector: 'app-history-filter-sheet',
  imports: [FormsModule, Button, Dialog, InputText, MultiSelect, Select, ToggleSwitch, LibraryPicker, UserAvatar],
  templateUrl: './history-filter-sheet.html',
  styleUrl: './history-filter-sheet.css',
})
export class HistoryFilterSheet {
  private readonly state = inject(HistoryState);
  readonly visible = model(false);
  /** Valeurs proposées (`GET /history/filters`). */
  readonly values = input<HistoryFiltersResponse>();
  /** Explication des lectures courtes (durée réglée dans les paramètres). */
  readonly shortHint = input('');

  /** Choix en cours : repris de l'état à chaque ouverture. */
  protected readonly draft = linkedSignal<{ open: boolean; filters: HistoryFilters }, HistoryFilters>({
    source: () => ({ open: this.visible(), filters: this.state.filters() }),
    computation: ({ filters }) => filters,
  });
  protected readonly sort = linkedSignal({
    source: () => ({ open: this.visible(), table: this.state.table() }),
    computation: ({ table }) => `${table.sortField}:${table.sortOrder}`,
  });
  protected readonly rows = linkedSignal({
    source: () => ({ open: this.visible(), table: this.state.table() }),
    computation: ({ table }) => table.rows,
  });

  protected readonly sortOptions = SORT_OPTIONS;
  protected readonly rowsPerPage = ROWS_PER_PAGE.map((value) => ({ label: String(value), value }));
  protected readonly users = computed(() => this.values()?.users ?? []);
  protected readonly clients = computed(() => (this.values()?.clients ?? []).map((client) => ({ label: client, value: client })));
  protected readonly methods = computed(() => (this.values()?.playMethods ?? []).map((method) => ({ label: playMethodLabel(method), value: method })));
  /** Nom de média choisi sur un écran large : montré ici pour pouvoir l'enlever (la recherche suffit sinon). */
  protected readonly hasMediaSearch = computed(() => this.state.filters().mediaSearch !== '');

  protected set<K extends keyof HistoryFilters>(key: K, value: HistoryFilters[K]): void {
    this.draft.update((draft) => ({ ...draft, [key]: value }));
  }

  protected apply(): void {
    const { search: _search, ...filters } = this.draft();
    const [sortField, sortOrder] = this.sort().split(':');
    const rows = this.rows();
    this.state.setFilters({ ...filters, mediaSearch: filters.mediaSearch.trim() });
    this.state.table.update((table) => ({ ...table, rows, sortField: sortField as HistorySort, sortOrder: sortOrder === '1' ? 1 : -1 }));
    this.visible.set(false);
  }

  protected clear(): void {
    const { search: _search, ...filters } = defaultHistoryFilters();
    this.state.setFilters(filters);
    this.visible.set(false);
  }
}
