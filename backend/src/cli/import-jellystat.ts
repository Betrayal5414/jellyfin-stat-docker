import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { invocationDirectory, loadConfig } from '../config/env.js';
import { createDatabase } from '../db/database.js';
import { getPendingMigrations } from '../db/migrator.js';
import { JellystatImporter, type ImportReport } from '../importers/jellystat/importer.js';
import { createLogger } from '../lib/logger.js';
import { ImportRepository } from '../repositories/import.repository.js';
import { hasFlag, runCli } from './support.js';

/**
 * Import d'un export JSONL Jellystat.
 * Usage : npm run import:jellystat -- --file <chemin> [--apply]
 * Sans --apply : SIMULATION (rien n'est enregistré, le rapport est celui de l'import réel).
 * Le rapport n'affiche que des compteurs et des codes : aucune donnée personnelle.
 */

const LABELS: Record<string, string> = {
  jf_libraries: 'Libraries',
  jf_library_items: 'Movies and shows',
  jf_library_seasons: 'Seasons',
  jf_library_episodes: 'Episodes',
  jf_users: 'Users',
  jf_playback_activity: 'Plays',
  jf_playback_reporting_plugin_data: 'Plugin Playback Reporting',
  jf_item_info: 'Files',
};

function print(report: ImportReport): void {
  const pad = (value: string | number, width: number) => String(value).padStart(width);
  console.log(`\n${report.mode === 'dry_run' ? 'DRY RUN (nothing was saved)' : 'IMPORT APPLIED'} — report no. ${report.runId}`);
  console.log(`File: ${report.file.name} — ${report.linesRead} lines read, ${report.invalidLines} unreadable`);
  if (report.file.previousApplies > 0) console.log(`Note: this file has already been imported ${report.file.previousApplies} time(s) (nothing will be duplicated).`);
  console.log(`\n${'Table'.padEnd(28)}${pad('read', 7)}${pad('imported', 11)}${pad('present', 11)}${pad('duplicates', 10)}${pad('out scope', 11)}${pad('invalid', 11)}${pad('tracked', 14)}`);
  for (const [table, c] of Object.entries(report.tables)) {
    console.log(`${(LABELS[table] ?? table).padEnd(28)}${pad(c.read, 7)}${pad(c.imported, 11)}${pad(c.existing, 11)}${pad(c.duplicates, 10)}${pad(c.outOfScope, 11)}${pad(c.invalid, 11)}${pad(c.overlapping, 14)}`);
  }
  console.log(`\nMinimal entries created: ${report.placeholders.items} media, ${report.placeholders.users} user(s); devices created: ${report.devicesCreated}; raw events: ${report.eventsCreated}`);
  const codes = Object.entries(report.issuesByCode);
  console.log(codes.length === 0 ? 'No issues.' : `Issues by code: ${codes.map(([code, n]) => `${code} × ${n}`).join(', ')}`);
  console.log(`Issue details: GET /api/v1/imports/${report.runId} (or table import_issues). Duration: ${Math.round(report.durationMs / 1000)} s.`);
}

await runCli(async () => {
  const fileIndex = process.argv.indexOf('--file');
  const file = fileIndex > 0 ? process.argv[fileIndex + 1] : undefined;
  if (!file) throw new Error('File expected: npm run import:jellystat -- --file <path> [--apply]');
  // Chemin relatif au dossier où la commande a été lancée (racine du projet avec npm --prefix backend).
  const path = resolve(invocationDirectory(), file);
  if (!existsSync(path)) throw new Error(`File not found: ${path}`);
  const mode = hasFlag('--apply') ? 'apply' : 'dry_run';

  const config = loadConfig();
  const db = createDatabase(config.db);
  try {
    const pending = await getPendingMigrations(db);
    if (pending.length > 0) throw new Error(`Pending migrations: ${pending.join(', ')}. Run “npm run db:migrate”.`);
    console.log(`${mode === 'apply' ? 'Import' : 'Import dry run'} into the database “${config.db.name}”…`);
    const importer = new JellystatImporter(db, createLogger({ level: 'warn', appEnv: config.appEnv }));
    const report = await importer.run(path, mode, (lines) => process.stdout.write(`\r  ${lines} lines processed`));
    print(report);
    if (mode === 'dry_run') console.log('\nTo save: run again with --apply.');
    const issues = await new ImportRepository(db).listIssues(report.runId, 5);
    if (issues.length > 0) {
      console.log('\nFirst issues:');
      for (const issue of issues) console.log(`  line ${issue.line_no ?? '-'} [${issue.severity}] ${issue.code}: ${issue.message}`);
    }
  } finally {
    await db.destroy();
  }
});
