/** Exclusions en cours de modification sur la page Paramètres (avant enregistrement). */
export interface ExclusionDraft {
  excludedUserIds: ReadonlySet<string>;
  untrackedLibraryIds: ReadonlySet<string>;
}
