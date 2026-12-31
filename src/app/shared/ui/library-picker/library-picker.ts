import { httpResource } from '@angular/common/http';
import { Component, computed, effect, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { LibraryDto, LibraryListResponse } from '@contracts';
import { Select } from '@openng/optimus-ui/select';
import { apiUrl } from '../../../core/api/api';

/** Valeur de l'option « Toutes les bibliothèques » (p-select traite `null` comme « aucun choix »). */
const ALL = 'all';
const JELLYFIN_ID = /^[0-9a-f]{32}$/;

/** Bibliothèque mémorisée sous `key` ; `null` (toutes) si absente, illisible ou stockage indisponible. */
export function readStoredLibrary(key: string | undefined): string | null {
  if (!key) return null;
  try {
    const value = localStorage.getItem(key);
    return value !== null && JELLYFIN_ID.test(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Bibliothèques proposées : actives, suivies, avec au moins un visionnage sauf avec `includeUnwatched` (l'API les trie par nom) ;
 * avec `collectionType`, seulement celles de ce type Jellyfin (`movies`, `tvshows`).
 */
export function selectableLibraries(libraries: readonly LibraryDto[], collectionType: string | null = null, includeUnwatched = false): LibraryDto[] {
  return libraries.filter(
    (library) => !library.archived && library.isTracked && (includeUnwatched || library.watchCount > 0) && (collectionType === null || library.collectionType === collectionType),
  );
}

/**
 * Choix de la bibliothèque des statistiques (p-select) : « Toutes les bibliothèques » ou l'une
 * d'elles (d'un seul type avec `collectionType`). Une bibliothèque mémorisée qui n'est plus proposée
 * revient à « toutes ». Utilisation : `<app-library-picker [(libraryId)]="bibliotheque" storageKey="…" />` ; avec
 * `storageKey`, le choix est mémorisé (valeur de départ : `readStoredLibrary(storageKey)`).
 */
@Component({
  selector: 'app-library-picker',
  imports: [FormsModule, Select],
  templateUrl: './library-picker.html',
  styleUrl: './library-picker.css',
})
export class LibraryPicker {
  /** Bibliothèque choisie ; `null` = toutes. */
  readonly libraryId = model<string | null>(null);
  /** Clé de mémorisation du choix (par page) ; sans clé, rien n'est mémorisé. */
  readonly storageKey = input<string>();
  /** Type Jellyfin des bibliothèques proposées (`movies` sur la page Films, `tvshows` sur Séries) ; `null` : toutes. */
  readonly collectionType = input<string | null>(null);
  /** Propose aussi les bibliothèques sans aucun visionnage (page « Médias non regardés »). */
  readonly includeUnwatched = input(false);
  /** Où ouvrir la liste : `body` dans une boîte, dont le contenu défile et la couperait. */
  readonly appendTo = input<'body'>();
  /** Toute la largeur disponible, sur tous les écrans (par défaut : sur téléphone seulement). */
  readonly fluid = input(false);

  protected readonly libraries = httpResource<LibraryListResponse>(() => apiUrl('libraries'));
  protected readonly options = computed(() => [
    { label: $localize`Toutes les bibliothèques`, value: ALL },
    ...selectableLibraries(this.libraries.hasValue() ? this.libraries.value().items : [], this.collectionType(), this.includeUnwatched()).map((library) => ({ label: library.name, value: library.id })),
  ]);
  protected readonly selected = computed(() => this.libraryId() ?? ALL);

  constructor() {
    // Bibliothèque mémorisée qui n'existe plus (supprimée, archivée) : retour à « toutes ».
    effect(() => {
      const id = this.libraryId();
      if (id === null || !this.libraries.hasValue()) return;
      if (!this.options().some((option) => option.value === id)) this.select(ALL);
    });
  }

  protected select(value: string): void {
    const id = value === ALL ? null : value;
    this.libraryId.set(id);
    const key = this.storageKey();
    if (!key) return;
    try {
      if (id === null) localStorage.removeItem(key);
      else localStorage.setItem(key, id);
    } catch {
      // Choix non mémorisé (stockage indisponible).
    }
  }
}
