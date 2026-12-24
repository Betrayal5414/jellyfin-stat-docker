import { NgTemplateOutlet } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { ExclusionLibraryDto, ExclusionUserDto, ExclusionsResponse } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { IconField } from '@openng/optimus-ui/iconfield';
import { InputIcon } from '@openng/optimus-ui/inputicon';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Message } from '@openng/optimus-ui/message';
import { SelectButton } from '@openng/optimus-ui/selectbutton';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { Tag } from '@openng/optimus-ui/tag';
import { apiErrorMessage, apiUrl } from '../../../core/api/api';
import { phoneLayout } from '../../../core/responsive/media-query';
import type { ExclusionDraft } from '../../../interfaces/exclusion-draft';
import type { SaveState } from '../../../interfaces/save-state';
import { PHONE_BUTTONS_PT } from '../../../core/responsive/phone-buttons';
import { UserAvatar } from '../../../shared/ui/user-avatar/user-avatar';
import { libraryType } from '../../libraries/library-format';
import { labelled } from '../../../shared/pipes/format';
import { countLabel } from '../../../core/i18n/plural';
import { ExclusionItem } from '../exclusion-item/exclusion-item';
import { SaveCard } from '../save-card/save-card';
import { SettingsApi } from '../settings-api';
import { SelectionPill } from '../../../shared/ui/selection-pill/selection-pill';

export function draftFrom(response: ExclusionsResponse | undefined): ExclusionDraft {
  return {
    excludedUserIds: new Set(response?.users.filter((user) => user.excluded).map((user) => user.id) ?? []),
    untrackedLibraryIds: new Set(response?.libraries.filter((library) => !library.tracked).map((library) => library.id) ?? []),
  };
}

/** Texte sans accents ni majuscules, pour la recherche. */
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr-FR');

/**
 * Onglet « Exclusions » : utilisateurs pris en compte dans les statistiques et bibliothèques suivies.
 * Les changements sont enregistrés ensemble (une seule reconstruction des statistiques). L'historique
 * garde toutes les lectures, quelles que soient les exclusions.
 */
@Component({
  selector: 'app-exclusion-settings',
  imports: [FormsModule, NgTemplateOutlet, Button, Card, IconField, InputIcon, InputText, Message, SelectButton, SelectionPill, Skeleton, Tag, ExclusionItem, SaveCard, UserAvatar],
  templateUrl: './exclusion-settings.html',
  styleUrl: './exclusion-settings.css',
})
export class ExclusionSettings {
  protected readonly text = { noUsers: $localize`Aucun utilisateur connu : lancez une synchronisation du catalogue.`, noMatch: $localize`Aucun utilisateur ne correspond.` };

  protected countUserLabel(user: string): string {
    return $localize`Compter ${user}:user: dans les statistiques`;
  }

  protected trackLibraryLabel(library: string): string {
    return $localize`Suivre la bibliothèque ${library}:library:`;
  }

  private readonly api = inject(SettingsApi);
  private readonly messages = inject(MessageService);

  protected readonly exclusions = httpResource<ExclusionsResponse>(() => apiUrl('settings/exclusions'));
  private readonly saved = computed(() => draftFrom(this.exclusions.value()));
  protected readonly draft = linkedSignal(() => this.saved());

  protected readonly users = computed(() => this.exclusions.value()?.users ?? []);
  protected readonly libraries = computed(() => this.exclusions.value()?.libraries ?? []);
  /** Recherche dans la liste des utilisateurs (sans accents ni majuscules). */
  protected readonly userQuery = signal('');
  /** Filtre par état : tous, comptés dans les statistiques ou exclus (choix en cours, enregistrés ou non). */
  protected readonly userFilter = signal<'all' | 'counted' | 'excluded'>('all');
  protected readonly userFilters = computed(() => {
    const total = this.users().length;
    const excluded = this.draft().excludedUserIds.size;
    return [
      { label: $localize`Tous ${total}:count:`, value: 'all' },
      { label: $localize`Comptés ${total - excluded}:count:`, value: 'counted' },
      { label: $localize`Exclus ${excluded}:count:`, value: 'excluded' },
    ];
  });
  protected readonly shownUsers = computed(() => {
    const query = fold(this.userQuery().trim());
    const filter = this.userFilter();
    return this.users().filter(
      (user) => (filter === 'all' || (filter === 'counted') === this.isCounted(user.id)) && (!query || fold(user.name).includes(query)),
    );
  });

  /** Utilisateurs exclus, en étiquette dans l'en-tête de la carte (choix en cours, enregistrés ou non). */
  protected readonly userSummary = computed(() => {
    const excluded = this.draft().excludedUserIds.size;
    const counted = countLabel(excluded, { one: $localize`:utilisateur:exclu`, other: $localize`:utilisateurs:exclus` });
    const value = $localize`${counted}:part: sur ${this.users().length}:total:`;
    return { value, severity: excluded > 0 ? 'warn' : 'secondary' } as const;
  });
  /** Bibliothèques prises en charge et non suivies, en étiquette dans l'en-tête de la carte. */
  protected readonly librarySummary = computed(() => {
    const supported = this.libraries().filter((library) => library.supported);
    const untracked = supported.filter((library) => this.draft().untrackedLibraryIds.has(library.id)).length;
    const counted = countLabel(untracked, { one: $localize`:bibliothèque:non suivie`, other: $localize`:bibliothèques:non suivies` });
    const value = $localize`${counted}:part: sur ${supported.length}:total:`;
    return { value, severity: untracked > 0 ? 'warn' : 'secondary' } as const;
  });
  /** Modifications non enregistrées, en clair : « Salon : exclu », « Documentaires : non suivie ». */
  protected readonly changes = computed(() => {
    const draft = this.draft();
    const saved = this.saved();
    return [
      ...this.users()
        .filter((user) => draft.excludedUserIds.has(user.id) !== saved.excludedUserIds.has(user.id))
        .map((user) => labelled(user.name, this.isCounted(user.id) ? $localize`compté` : $localize`exclu`)),
      ...this.libraries()
        .filter((library) => draft.untrackedLibraryIds.has(library.id) !== saved.untrackedLibraryIds.has(library.id))
        .map((library) => labelled(library.name, this.isTracked(library.id) ? $localize`suivie` : $localize`non suivie`)),
    ];
  });

  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  /** Carte d'enregistrement : en tête sur ordinateur, en bas de l'écran sur téléphone dès qu'il y a une modification. */
  protected readonly status = computed<SaveState>(() => {
    if (this.saving()) return 'saving';
    if (this.saveError()) return 'error';
    return this.changes().length > 0 ? 'dirty' : 'ok';
  });
  protected readonly statusTitle = computed(() => {
    const count = this.changes().length;
    switch (this.status()) {
      case 'saving':
        return $localize`Enregistrement…`;
      case 'error':
        return $localize`Échec de l’enregistrement`;
      case 'dirty':
        return countLabel(count, { one: $localize`modification non enregistrée`, other: $localize`modifications non enregistrées` });
      default:
        return $localize`Exclusions à jour`;
    }
  });
  protected readonly statusDetail = computed(() => {
    if (this.status() === 'error') return $localize`${this.saveError()}:error: Vos modifications sont gardées : réessayez.`;
    return this.changes().join(' · ') || $localize`Les statistiques sont recalculées après chaque changement enregistré.`;
  });

  protected readonly phone = phoneLayout();
  protected readonly phoneButtons = PHONE_BUTTONS_PT;

  /** Sous le nom d'un utilisateur : ce qui le distingue, rien pour un utilisateur ordinaire. */
  protected userNote(user: ExclusionUserDto): string | null {
    const notes = [user.archived ? $localize`Supprimé de Jellyfin` : null, user.isAdministrator ? $localize`Administrateur` : null].filter(Boolean);
    if (this.isCounted(user.id)) return notes.join(' · ') || null;
    // Plus court avec une autre précision : la tuile garde sa hauteur.
    return notes.length > 0 ? [$localize`Exclu`, ...notes].join(' · ') : $localize`Exclu des statistiques`;
  }

  protected libraryNote(library: ExclusionLibraryDto): string | null {
    if (!library.supported) return $localize`Non prise en charge`;
    return this.isTracked(library.id) ? null : $localize`Non suivie`;
  }

  protected libraryIcon(library: ExclusionLibraryDto): string {
    return libraryType(library.collectionType).icon;
  }

  protected isCounted(userId: string): boolean {
    return !this.draft().excludedUserIds.has(userId);
  }

  protected isTracked(libraryId: string): boolean {
    return !this.draft().untrackedLibraryIds.has(libraryId);
  }

  protected setCounted(userId: string, counted: boolean): void {
    this.draft.update((draft) => ({ ...draft, excludedUserIds: toggle(draft.excludedUserIds, userId, !counted) }));
  }

  protected setTracked(libraryId: string, tracked: boolean): void {
    this.draft.update((draft) => ({ ...draft, untrackedLibraryIds: toggle(draft.untrackedLibraryIds, libraryId, !tracked) }));
  }

  /** Réintègre tous les utilisateurs (à enregistrer). */
  protected includeAll(): void {
    this.draft.update((draft) => ({ ...draft, excludedUserIds: new Set<string>() }));
  }

  protected cancel(): void {
    this.draft.set(this.saved());
    this.saveError.set(null);
  }

  protected async save(): Promise<void> {
    this.saveError.set(null);
    this.saving.set(true);
    try {
      const { excludedUserIds, untrackedLibraryIds } = this.draft();
      const response = await this.api.saveExclusions({ excludedUserIds: [...excludedUserIds], untrackedLibraryIds: [...untrackedLibraryIds] });
      this.exclusions.set(response);
      this.messages.add({
        severity: 'success',
        summary: $localize`Exclusions enregistrées`,
        detail: response.rebuildRequested ? $localize`Les statistiques sont en cours de reconstruction. L’historique n’est pas modifié.` : $localize`Aucun changement.`,
        life: 4000,
      });
    } catch (error) {
      this.saveError.set(apiErrorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }
}

function toggle(set: ReadonlySet<string>, id: string, present: boolean): ReadonlySet<string> {
  const next = new Set(set);
  if (present) next.add(id);
  else next.delete(id);
  return next;
}
