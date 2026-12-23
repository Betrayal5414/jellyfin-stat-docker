/** Morceau d'une ligne des notes de version : texte, gras (`**…**`) ou code (`` `…` ``). */
export interface ReleaseNoteInline {
  kind: 'text' | 'strong' | 'code';
  text: string;
}
