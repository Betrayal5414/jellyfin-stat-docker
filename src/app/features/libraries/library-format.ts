import type { LibraryDto } from '@contracts';

const TYPES: Record<string, { label: string; icon: string }> = {
  movies: { label: 'Films', icon: 'ti ti-movie' },
  tvshows: { label: 'Séries', icon: 'ti ti-device-tv' },
  homevideos: { label: 'Vidéos personnelles', icon: 'ti ti-video' },
  musicvideos: { label: 'Clips', icon: 'ti ti-video' },
  books: { label: 'Livres', icon: 'ti ti-books' },
  music: { label: 'Musique', icon: 'ti ti-music' },
  boxsets: { label: 'Collections', icon: 'ti ti-stack-2' },
};

/** Type d'une bibliothèque en clair, avec son icône Tabler. */
export function libraryType(collectionType: string | null): { label: string; icon: string } {
  return (collectionType ? TYPES[collectionType] : undefined) ?? { label: 'Autre', icon: 'ti ti-folder' };
}

const plural = (count: number, one: string, many: string) => `${count.toLocaleString('fr-FR')} ${count > 1 ? many : one}`;

/** Contenu d'une bibliothèque en clair : « 551 films », « 125 séries · 3 180 épisodes », « 12 éléments ». */
export function libraryContent(itemCounts: Readonly<Record<string, number>>): string {
  const parts: string[] = [];
  if (itemCounts['Movie']) parts.push(plural(itemCounts['Movie'], 'film', 'films'));
  if (itemCounts['Series']) parts.push(plural(itemCounts['Series'], 'série', 'séries'));
  if (itemCounts['Episode']) parts.push(plural(itemCounts['Episode'], 'épisode', 'épisodes'));
  if (parts.length > 0) return parts.join(' · ');
  const other = Object.values(itemCounts).reduce((sum, count) => sum + count, 0);
  return other > 0 ? plural(other, 'élément', 'éléments') : 'Vide';
}

/**
 * Types de bibliothèque non pris en charge (audio, livres, photos, listes de lecture…, décision D7) :
 * copie de `SKIPPED_COLLECTION_TYPES` du backend (`services/sync/catalog-sync.ts`), à garder alignée.
 */
const UNSUPPORTED_COLLECTION_TYPES: ReadonlySet<string> = new Set([
  'music',
  'musicvideos',
  'books',
  'photos',
  'playlists',
  'boxsets',
  'livetv',
  'trailers',
]);

/**
 * Bibliothèques présentées, par nom : seulement les bibliothèques suivies, présentes dans Jellyfin
 * et prises en charge. Les non suivies, les supprimées de Jellyfin (archivées) et les non prises en
 * charge (livres, musique, listes de lecture…) sont écartées.
 */
export function displayedLibraries(libraries: readonly LibraryDto[]): LibraryDto[] {
  return libraries
    .filter((library) => library.isTracked && !library.archived && !UNSUPPORTED_COLLECTION_TYPES.has(library.collectionType ?? ''))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}
