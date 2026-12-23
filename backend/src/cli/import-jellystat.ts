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
  jf_libraries: 'Bibliothèques',
  jf_library_items: 'Films et séries',
  jf_library_seasons: 'Saisons',
  jf_library_episodes: 'Épisodes',
  jf_users: 'Utilisateurs',
  jf_playback_activity: 'Lectures',
  jf_playback_reporting_plugin_data: 'Plugin Playback Reporting',
  jf_item_info: 'Fichiers',
};

function print(report: ImportReport): void {
  const pad = (value: string | number, width: number) => String(value).padStart(width);
  console.log(`\n${report.mode === 'dry_run' ? 'SIMULATION (rien n’a été enregistré)' : 'IMPORT APPLIQUÉ'} — rapport n° ${report.runId}`);
  console.log(`Fichier : ${report.file.name} — ${report.linesRead} lignes lues, ${report.invalidLines} illisible(s)`);
  if (report.file.previousApplies > 0) console.log(`Attention : ce fichier a déjà été importé ${report.file.previousApplies} fois (rien ne sera dupliqué).`);
  console.log(`\n${'Table'.padEnd(28)}${pad('lues', 7)}${pad('importées', 11)}${pad('présentes', 11)}${pad('doublons', 10)}${pad('hors pér.', 11)}${pad('invalides', 11)}${pad('déjà suivies', 14)}`);
  for (const [table, c] of Object.entries(report.tables)) {
    console.log(`${(LABELS[table] ?? table).padEnd(28)}${pad(c.read, 7)}${pad(c.imported, 11)}${pad(c.existing, 11)}${pad(c.duplicates, 10)}${pad(c.outOfScope, 11)}${pad(c.invalid, 11)}${pad(c.overlapping, 14)}`);
  }
  console.log(`\nFiches minimales créées : ${report.placeholders.items} média(s), ${report.placeholders.users} utilisateur(s) ; appareils créés : ${report.devicesCreated} ; événements bruts : ${report.eventsCreated}`);
  const codes = Object.entries(report.issuesByCode);
  console.log(codes.length === 0 ? 'Aucune anomalie.' : `Anomalies par code : ${codes.map(([code, n]) => `${code} × ${n}`).join(', ')}`);
  console.log(`Détail des anomalies : GET /api/v1/imports/${report.runId} (ou table import_issues). Durée : ${Math.round(report.durationMs / 1000)} s.`);
}

await runCli(async () => {
  const fileIndex = process.argv.indexOf('--file');
  const file = fileIndex > 0 ? process.argv[fileIndex + 1] : undefined;
  if (!file) throw new Error('Fichier attendu : npm run import:jellystat -- --file <chemin> [--apply]');
  // Chemin relatif au dossier où la commande a été lancée (racine du projet avec npm --prefix backend).
  const path = resolve(invocationDirectory(), file);
  if (!existsSync(path)) throw new Error(`Fichier introuvable : ${path}`);
  const mode = hasFlag('--apply') ? 'apply' : 'dry_run';

  const config = loadConfig();
  const db = createDatabase(config.db);
  try {
    const pending = await getPendingMigrations(db);
    if (pending.length > 0) throw new Error(`Migrations en attente : ${pending.join(', ')}. Lancer « npm run db:migrate ».`);
    console.log(`${mode === 'apply' ? 'Import' : 'Simulation de l’import'} vers la base « ${config.db.name} »…`);
    const importer = new JellystatImporter(db, createLogger({ level: 'warn', appEnv: config.appEnv }));
    const report = await importer.run(path, mode, (lines) => process.stdout.write(`\r  ${lines} lignes traitées`));
    print(report);
    if (mode === 'dry_run') console.log('\nPour enregistrer : relancer avec --apply.');
    const issues = await new ImportRepository(db).listIssues(report.runId, 5);
    if (issues.length > 0) {
      console.log('\nPremières anomalies :');
      for (const issue of issues) console.log(`  ligne ${issue.line_no ?? '-'} [${issue.severity}] ${issue.code} : ${issue.message}`);
    }
  } finally {
    await db.destroy();
  }
});
