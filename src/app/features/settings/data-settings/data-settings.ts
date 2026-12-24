import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { HistoryListResponse, PlaybackSessionDto } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { Dialog } from '@openng/optimus-ui/dialog';
import { Message } from '@openng/optimus-ui/message';
import { Paginator } from '@openng/optimus-ui/paginator';
import { TableModule } from '@openng/optimus-ui/table';
import { Tag } from '@openng/optimus-ui/tag';
import { apiErrorMessage, apiUrl } from '../../../core/api/api';
import { itemImageUrl } from '../../../core/api/stats-query';
import { SessionActions } from '../../../core/history/session-actions';
import { phoneLayout, stackedLayout } from '../../../core/responsive/media-query';
import { DATE_TIME_FORMAT, sessionEpisodeLabel, sessionTitle } from '../../../shared/pipes/format';
import { DurationPipe } from '../../../shared/pipes/format.pipes';
import { Poster } from '../../../shared/ui/poster/poster';
import { BackupSettings } from '../backup-settings/backup-settings';
import { JellystatImport } from '../jellystat-import/jellystat-import';
import { SettingsApi } from '../settings-api';
import { activeLocale } from '../../../core/i18n/active-language';
import { countLabel } from '../../../core/i18n/plural';

/** Nombre de lectures masquées affichées (les plus récentes). */
export const HIDDEN_LIMIT = 100;

/**
 * Onglet « Données » : sauvegardes, lectures masquées (rendues visibles d'un clic) et imports Jellystat. Aucune
 * donnée n'est jamais supprimée : le masquage remplace la suppression de Jellystat.
 */
@Component({
  selector: 'app-data-settings',
  imports: [DatePipe, DurationPipe, RouterLink, Button, Card, Dialog, Message, Paginator, Poster, Tag, TableModule, BackupSettings, JellystatImport],
  templateUrl: './data-settings.html',
  styleUrl: './data-settings.css',
})
export class DataSettings {
  protected readonly hiddenTotalText = computed(() => this.hiddenTotal().toLocaleString(activeLocale()));
  protected readonly hiddenCount = computed(() => countLabel(this.hiddenTotal(), { one: $localize`lecture masquée`, other: $localize`lectures masquées` }));
  protected readonly unhideAllLabel = computed(() =>
    this.hiddenTotal() > this.hiddenRows().length ? $localize`Rendre visibles ces ${this.hiddenRows().length}:count:` : $localize`Tout rendre visible`,
  );

  protected unhideLabel(session: PlaybackSessionDto): string {
    return $localize`Rendre visible la lecture de ${this.mediaTitle(session)}:title: par ${session.user.name}:user:`;
  }

  protected readonly dateTimeFormat = DATE_TIME_FORMAT;
  private readonly api = inject(SettingsApi);
  private readonly messages = inject(MessageService);
  private readonly sessionActions = inject(SessionActions);

  protected readonly hidden = httpResource<HistoryListResponse>(() => ({
    url: apiUrl('history'),
    params: { hidden: 'only', includeShort: true, limit: HIDDEN_LIMIT },
  }));

  protected readonly hiddenRows = computed(() => this.hidden.value()?.items ?? []);
  protected readonly hiddenTotal = computed(() => this.hidden.value()?.total ?? 0);
  /** Nombre de lectures masquées, en étiquette dans l'en-tête de la carte. */
  protected readonly hiddenLabel = computed(() => {
    const total = this.hiddenTotal();
    return total === 0 ? $localize`Aucune` : countLabel(total, { one: $localize`lecture`, other: $localize`lectures` });
  });

  protected readonly pending = signal<number | null>(null);
  /** Boîte de dialogue des lectures masquées (la liste peut être longue). */
  protected readonly hiddenOpen = signal(false);
  protected readonly hiddenPerPage = 10;
  /** Téléphone : champs et boutons sur toute la largeur. */
  protected readonly phone = phoneLayout();
  /** Téléphone et tablette : liste au lieu du tableau, avec sa page (ramenée à la dernière quand elle raccourcit). */
  protected readonly stacked = stackedLayout();
  protected readonly hiddenFirst = linkedSignal<PlaybackSessionDto[], number>({
    source: this.hiddenRows,
    computation: (rows, previous) => Math.min(previous?.value ?? 0, Math.max(0, Math.ceil(rows.length / this.hiddenPerPage) - 1) * this.hiddenPerPage),
  });
  protected readonly hiddenPage = computed(() => this.hiddenRows().slice(this.hiddenFirst(), this.hiddenFirst() + this.hiddenPerPage));
  protected readonly unhidingAll = signal(false);
  protected readonly error = signal<string | null>(null);

  // Les lignes de p-table ne sont pas typées : libellés calculés par méthode.
  protected mediaTitle(session: PlaybackSessionDto): string {
    return sessionTitle(session);
  }

  protected mediaEpisode(session: PlaybackSessionDto): string {
    return sessionEpisodeLabel(session);
  }

  /** Affiche du média ; celle de la série pour un épisode (comme dans l'historique). */
  protected imageUrl(session: PlaybackSessionDto): string {
    return itemImageUrl(session.series?.id ?? session.item.id, null, 80);
  }

  /** Rend visibles toutes les lectures chargées (les 100 plus récentes au plus), en une requête. */
  protected async unhideAll(): Promise<void> {
    this.error.set(null);
    this.unhidingAll.set(true);
    try {
      if (await this.sessionActions.setHidden(this.hiddenRows().map((session) => session.id), false)) this.hidden.reload();
    } finally {
      this.unhidingAll.set(false);
    }
  }

  protected async unhide(session: PlaybackSessionDto): Promise<void> {
    this.error.set(null);
    this.pending.set(session.id);
    try {
      await this.api.setSessionHidden(session.id, false);
      this.messages.add({ severity: 'success', summary: $localize`Lecture rendue visible`, detail: $localize`Elle compte de nouveau dans les statistiques.`, life: 3000 });
      this.hidden.reload();
    } catch (error) {
      this.error.set(apiErrorMessage(error));
    } finally {
      this.pending.set(null);
    }
  }
}
