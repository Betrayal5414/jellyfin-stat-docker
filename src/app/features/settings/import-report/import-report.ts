import { Component, computed, input } from '@angular/core';
import type { ImportReportDto, ImportTableCountersDto } from '@contracts';
import { TableModule } from '@openng/optimus-ui/table';
import { stackedLayout } from '../../../core/responsive/media-query';
import { formatDuration } from '../../../shared/pipes/format';
import { activeLocale } from '../../../core/i18n/active-language';
import { countLabel } from '../../../core/i18n/plural';

/** Tables de l'export Jellystat, en clair. */
export const JELLYSTAT_TABLE_LABELS: Record<string, string> = {
  jf_libraries: $localize`Bibliothèques`,
  jf_library_items: $localize`Films et séries`,
  jf_library_seasons: $localize`Saisons`,
  jf_library_episodes: $localize`Épisodes`,
  jf_users: $localize`Utilisateurs`,
  jf_playback_activity: $localize`Lectures`,
  jf_playback_reporting_plugin_data: $localize`Plugin Playback Reporting`,
  jf_item_info: $localize`Fichiers`,
};

/** Raisons pour lesquelles des lignes lues ne sont pas importées (colonnes du tableau). */
const SKIPPED: { key: keyof ImportTableCountersDto; label: string }[] = [
  { key: 'existing', label: $localize`Déjà présentes` },
  { key: 'duplicates', label: $localize`Doublons` },
  { key: 'outOfScope', label: $localize`Hors périmètre` },
  { key: 'invalid', label: $localize`Invalides` },
  { key: 'overlapping', label: $localize`Déjà suivies en direct` },
];

/** Résumé d'un rapport en une ligne : lectures importées (ou à importer) et anomalies. */
export function reportSummary(report: ImportReportDto | null): string {
  if (!report) return '—';
  const plays = report.tables['jf_playback_activity'];
  const verb = report.mode === 'dry_run' ? $localize`à importer` : $localize`importées`;
  const playsText = plays
    ? $localize`${plays.imported.toLocaleString(activeLocale())}:imported: lectures ${verb}:verb: sur ${plays.read.toLocaleString(activeLocale())}:read:`
    : $localize`aucune lecture`;
  const issues = Object.values(report.issuesByCode).reduce((sum, n) => sum + n, 0);
  const issuesText = issues === 0 ? $localize`aucune anomalie` : countLabel(issues, { one: $localize`anomalie`, other: $localize`anomalies` });
  return `${playsText} · ${issuesText}`;
}

/**
 * Récapitulatif d'une simulation ou d'un import Jellystat : lignes lues, compteurs par table et
 * anomalies. Affiché dans la boîte de dialogue d'import et dans la liste des imports. Sur téléphone et tablette, une
 * liste sans les compteurs à zéro remplace le tableau.
 */
@Component({
  selector: 'app-import-report',
  imports: [TableModule],
  templateUrl: './import-report.html',
  styleUrl: './import-report.css',
})
export class ImportReport {
  protected readonly tablePt = { table: { 'aria-label': $localize`Compteurs par table de l’export` } };

  readonly report = input.required<ImportReportDto>();
  /** Place étroite (liste des imports) : la liste à la place du tableau, sur tous les écrans. */
  readonly compact = input(false);

  protected readonly stacked = stackedLayout();
  protected readonly meta = computed(() => {
    const report = this.report();
    const read = report.linesRead.toLocaleString(activeLocale());
    const invalid = report.invalidLines.toLocaleString(activeLocale());
    return $localize`${read}:read: lignes lues, ${invalid}:invalid: illisible(s) · durée ${formatDuration(report.durationMs)}:duration:`;
  });
  protected readonly importedLabel = computed(() => (this.report().mode === 'dry_run' ? $localize`À importer` : $localize`Importées`));
  protected readonly tables = computed(() =>
    Object.entries(this.report().tables).map(([table, counters]) => ({
      label: JELLYSTAT_TABLE_LABELS[table] ?? table,
      counters,
      details: SKIPPED.map(({ key, label }) => ({ label, value: counters[key] })).filter(({ value }) => value > 0),
    })),
  );
  protected readonly issues = computed(() => Object.entries(this.report().issuesByCode).map(([code, count]) => ({ code, count })));
  protected readonly format = (value: number) => value.toLocaleString(activeLocale());

  /** « 4 290 à importer sur 4 294 » ; sans le total quand toutes les lignes lues sont importées. */
  protected importedText(counters: ImportTableCountersDto): string {
    const imported = this.format(counters.imported);
    const label = this.importedLabel().toLowerCase();
    if (counters.read === counters.imported) return `${imported} ${label}`;
    return $localize`${imported}:imported: ${label}:label: sur ${this.format(counters.read)}:read:`;
  }
}
