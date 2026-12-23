import { Component, computed, input } from '@angular/core';
import type { ImportReportDto, ImportTableCountersDto } from '@contracts';
import { TableModule } from '@openng/optimus-ui/table';
import { stackedLayout } from '../../../core/responsive/media-query';
import { formatDuration } from '../../../shared/pipes/format';

/** Tables de l'export Jellystat, en clair. */
export const JELLYSTAT_TABLE_LABELS: Record<string, string> = {
  jf_libraries: 'Bibliothèques',
  jf_library_items: 'Films et séries',
  jf_library_seasons: 'Saisons',
  jf_library_episodes: 'Épisodes',
  jf_users: 'Utilisateurs',
  jf_playback_activity: 'Lectures',
  jf_playback_reporting_plugin_data: 'Plugin Playback Reporting',
  jf_item_info: 'Fichiers',
};

/** Raisons pour lesquelles des lignes lues ne sont pas importées (colonnes du tableau). */
const SKIPPED: { key: keyof ImportTableCountersDto; label: string }[] = [
  { key: 'existing', label: 'Déjà présentes' },
  { key: 'duplicates', label: 'Doublons' },
  { key: 'outOfScope', label: 'Hors périmètre' },
  { key: 'invalid', label: 'Invalides' },
  { key: 'overlapping', label: 'Déjà suivies en direct' },
];

/** Résumé d'un rapport en une ligne : lectures importées (ou à importer) et anomalies. */
export function reportSummary(report: ImportReportDto | null): string {
  if (!report) return '—';
  const plays = report.tables['jf_playback_activity'];
  const verb = report.mode === 'dry_run' ? 'à importer' : 'importées';
  const playsText = plays ? `${plays.imported.toLocaleString('fr-FR')} lectures ${verb} sur ${plays.read.toLocaleString('fr-FR')}` : 'aucune lecture';
  const issues = Object.values(report.issuesByCode).reduce((sum, n) => sum + n, 0);
  return `${playsText} · ${issues === 0 ? 'aucune anomalie' : `${issues.toLocaleString('fr-FR')} anomalie${issues > 1 ? 's' : ''}`}`;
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
  readonly report = input.required<ImportReportDto>();
  /** Place étroite (liste des imports) : la liste à la place du tableau, sur tous les écrans. */
  readonly compact = input(false);

  protected readonly stacked = stackedLayout();
  protected readonly meta = computed(() => {
    const report = this.report();
    return `${report.linesRead.toLocaleString('fr-FR')} lignes lues, ${report.invalidLines.toLocaleString('fr-FR')} illisible(s) · durée ${formatDuration(report.durationMs)}`;
  });
  protected readonly importedLabel = computed(() => (this.report().mode === 'dry_run' ? 'À importer' : 'Importées'));
  protected readonly tables = computed(() =>
    Object.entries(this.report().tables).map(([table, counters]) => ({
      label: JELLYSTAT_TABLE_LABELS[table] ?? table,
      counters,
      details: SKIPPED.map(({ key, label }) => ({ label, value: counters[key] })).filter(({ value }) => value > 0),
    })),
  );
  protected readonly issues = computed(() => Object.entries(this.report().issuesByCode).map(([code, count]) => ({ code, count })));
  protected readonly format = (value: number) => value.toLocaleString('fr-FR');

  /** « 4 290 à importer sur 4 294 » ; sans le total quand toutes les lignes lues sont importées. */
  protected importedText(counters: ImportTableCountersDto): string {
    const total = counters.read === counters.imported ? '' : ` sur ${this.format(counters.read)}`;
    return `${this.format(counters.imported)} ${this.importedLabel().toLowerCase()}${total}`;
  }
}
