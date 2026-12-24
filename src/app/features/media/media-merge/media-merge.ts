import { HttpClient, HttpContext, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import type { CatalogResponse, ItemDetailResponse, MergeItemRequest, MergeItemResponse, SeriesEpisodesResponse } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { Button, ButtonDirective, ButtonIcon, ButtonLabel } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Message } from '@openng/optimus-ui/message';
import { RadioButton } from '@openng/optimus-ui/radiobutton';
import { Listbox } from '@openng/optimus-ui/listbox';
import { firstValueFrom } from 'rxjs';
import { SILENT_ERRORS, apiErrorMessage, apiUrl } from '../../../core/api/api';
import { countLabel } from '../../../core/i18n/plural';

/** Nombre de fiches proposées dans la fenêtre de fusion. */
export const MERGE_CANDIDATE_LIMIT = 8;

/** Adresse de la fiche d'un média (film, série, épisode ; une saison renvoie à sa série). */
export function mediaLink(media: { id: string; type: string; seriesId: string | null }): string[] {
  if (media.type === 'Movie') return ['/films', media.id];
  if (media.type === 'Episode' && media.seriesId) return ['/series', media.seriesId, 'episodes', media.id];
  if (media.type === 'Season' && media.seriesId) return ['/series', media.seriesId];
  return ['/series', media.id];
}

const plural = (count: number, one: string, many: string) => countLabel(count, { one, other: many });

/** Épisodes proposés comme destination, groupés par saison (`p-select` en groupes). */
export function episodeGroups(response: SeriesEpisodesResponse): { label: string; items: { label: string; value: string }[] }[] {
  return response.seasons
    .map((season) => ({
      label: season.name,
      items: season.episodes
        .filter((episode) => !episode.archived && !episode.isPlaceholder)
        .map((episode) => ({ label: episode.indexNumber === null ? episode.name : `${episode.indexNumber}. ${episode.name}`, value: episode.id })),
    }))
    .filter((group) => group.items.length > 0);
}

/**
 * Ancienne fiche dont les lectures peuvent rejoindre la fiche actuelle :
 * - média supprimé de Jellyfin puis recréé (nouveaux identifiants), fiche archivée ;
 * - fiche minimale de l'import Jellystat (ancien identifiant que Jellyfin ne connaît plus).
 * Fiche déjà rattachée : lien vers celle qui la remplace, où ses lectures ont été déplacées.
 * Sinon, bouton « Fusionner avec… » (série, film ou épisode). La fenêtre cherche la fiche actuelle
 * dans le catalogue (même type, médias présents seulement) ; pour un épisode, la série d'abord, puis
 * l'épisode. Après la fusion, la fiche choisie s'ouvre. Rien n'est affiché pour un média présent.
 */
@Component({
  selector: 'app-media-merge',
  imports: [FormsModule, RouterLink, Button, ButtonDirective, ButtonIcon, ButtonLabel, Dialog, InputText, Listbox, Message, RadioButton],
  templateUrl: './media-merge.html',
  styleUrl: './media-merge.css',
})
export class MediaMerge {
  protected readonly text = {
    searchShow: $localize`Rechercher la série`,
    searchItem: $localize`Rechercher la nouvelle fiche`,
    shows: $localize`Séries présentes dans Jellyfin`,
    items: $localize`Fiches présentes dans Jellyfin`,
  };

  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly messages = inject(MessageService);

  readonly detail = input.required<ItemDetailResponse>();

  protected readonly replacement = computed(() => {
    const replacedBy = this.detail().replacedBy;
    return replacedBy ? { name: replacedBy.name, link: mediaLink(replacedBy) } : null;
  });
  /** Fiche minimale de l'import Jellystat (sinon : fiche supprimée de Jellyfin). */
  protected readonly imported = computed(() => this.detail().media.isPlaceholder && !this.detail().media.archived);
  private readonly mergeType = computed(() => {
    const { media, replacedBy } = this.detail();
    const old = media.archived || media.isPlaceholder;
    return old && !replacedBy && (media.type === 'Series' || media.type === 'Movie' || media.type === 'Episode') ? media.type : null;
  });
  protected readonly canMerge = computed(() => this.mergeType() !== null);
  protected readonly isSeries = computed(() => this.detail().media.type === 'Series');
  protected readonly isEpisode = computed(() => this.detail().media.type === 'Episode');
  protected readonly dialogTitle = computed(() =>
    this.isEpisode() ? $localize`Fusionner avec un autre épisode` : this.isSeries() ? $localize`Fusionner avec une autre série` : $localize`Fusionner avec un autre film`,
  );

  protected readonly open = signal(false);
  protected readonly search = signal('');
  /** Fiche choisie dans la liste : la destination, ou la série de l'épisode cherché. */
  protected readonly pickedId = signal<string | null>(null);
  /** Épisode choisi dans la série retenue. */
  protected readonly episodeId = signal<string | null>(null);
  protected readonly targetId = computed(() => (this.isEpisode() ? this.episodeId() : this.pickedId()));
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);

  /** Fiches présentes du même type, cherchées par nom (les fiches supprimées ne sont pas proposées). */
  protected readonly candidates = httpResource<CatalogResponse>(() => {
    const mergeType = this.mergeType();
    if (!this.open() || !mergeType) return undefined;
    const type = mergeType === 'Episode' ? 'Series' : mergeType;
    const q = this.search().trim().slice(0, 100);
    return {
      url: apiUrl('items'),
      params: { type, sort: 'title', limit: MERGE_CANDIDATE_LIMIT, ...(q ? { q } : {}) },
      context: new HttpContext().set(SILENT_ERRORS, true),
    };
  });
  protected readonly options = computed(() =>
    (this.candidates.hasValue() ? this.candidates.value().items : [])
      .filter((entry) => entry.media.id !== this.detail().media.id)
      .map((entry) => ({ id: entry.media.id, name: entry.media.name, year: entry.media.productionYear })),
  );
  protected readonly candidatesError = computed(() => {
    const error = this.candidates.error();
    return error ? apiErrorMessage(error) : null;
  });
  /** Épisodes de la série choisie (épisode à fusionner). */
  private readonly seriesEpisodes = httpResource<SeriesEpisodesResponse>(() => {
    const seriesId = this.pickedId();
    if (!this.open() || !this.isEpisode() || !seriesId) return undefined;
    return { url: apiUrl(`items/${encodeURIComponent(seriesId)}/episodes`), context: new HttpContext().set(SILENT_ERRORS, true) };
  });
  protected readonly episodeOptions = computed(() => (this.seriesEpisodes.hasValue() ? episodeGroups(this.seriesEpisodes.value()) : []));
  protected readonly episodesLoading = computed(() => this.seriesEpisodes.isLoading());
  protected readonly episodesError = computed(() => {
    const error = this.seriesEpisodes.error();
    return error ? apiErrorMessage(error) : null;
  });

  protected show(): void {
    // Épisode : on cherche sa série (nom de la série de la fiche).
    this.search.set(this.isEpisode() ? (this.detail().series?.name ?? '') : this.detail().media.name);
    this.pickedId.set(null);
    this.episodeId.set(null);
    this.error.set(null);
    this.open.set(true);
  }

  protected close(): void {
    if (!this.submitting()) this.open.set(false);
  }

  /** Nouvelle recherche : plus de fiche ni d'épisode choisis. */
  protected setSearch(text: string): void {
    this.search.set(text);
    this.pickedId.set(null);
    this.episodeId.set(null);
  }

  protected pick(id: string): void {
    this.pickedId.set(id);
    this.episodeId.set(null);
  }

  protected async merge(): Promise<void> {
    const type = this.mergeType();
    const targetId = this.targetId();
    if (!type || !targetId || this.submitting()) return;
    const targetName = this.isEpisode()
      ? this.episodeOptions().flatMap((group) => group.items).find((item) => item.value === targetId)?.label
      : this.options().find((option) => option.id === targetId)?.name;
    const seriesId = this.isEpisode() ? this.pickedId() : null;
    this.error.set(null);
    this.submitting.set(true);
    try {
      const body: MergeItemRequest = { targetId };
      const result = await firstValueFrom(
        this.http.post<MergeItemResponse>(apiUrl(`items/${encodeURIComponent(this.detail().media.id)}/merge`), body, {
          context: new HttpContext().set(SILENT_ERRORS, true),
        }),
      );
      const moved = plural(result.movedSessions, $localize`lecture rattachée`, $localize`lectures rattachées`);
      const remaining = plural(result.unmatchedSessions, $localize`lecture reste`, $localize`lectures restent`);
      const left = result.unmatchedSessions > 0 ? ' ' + $localize`${remaining}:remaining: sur l’ancienne fiche (épisodes sans équivalent).` : '';
      const target = targetName ?? $localize`la nouvelle fiche`;
      this.messages.add({ severity: 'success', summary: $localize`Fusion`, detail: $localize`${moved}:moved: à « ${target}:target: ».` + left, life: 6000 });
      this.open.set(false);
      await this.router.navigate(mediaLink({ id: targetId, type, seriesId }));
    } catch (error) {
      this.error.set(apiErrorMessage(error));
    } finally {
      this.submitting.set(false);
    }
  }
}
