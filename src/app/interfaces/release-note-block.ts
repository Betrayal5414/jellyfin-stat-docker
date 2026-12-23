import type { ReleaseNoteInline } from './release-note-inline';

/** Bloc des notes de version : titre (`###`, `####`), paragraphe ou liste à puces. */
export type ReleaseNoteBlock =
  | { kind: 'heading'; level: 3 | 4; content: ReleaseNoteInline[] }
  | { kind: 'paragraph'; content: ReleaseNoteInline[] }
  | { kind: 'list'; items: ReleaseNoteInline[][] };
