import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import type { Insertable } from 'kysely';
import type { z } from 'zod';
import type { Db } from '../../db/database.js';
import type { ImportIssuesTable, MediaItemsTable } from '../../db/schema.js';
import type { Logger } from '../../lib/logger.js';
import { ImportRepository, type KnownItem } from '../../repositories/import.repository.js';
import { PlaybackEventRepository } from '../../repositories/playback-event.repository.js';
import { PlaybackSessionRepository } from '../../repositories/playback-session.repository.js';
import { normalizeEvent, serializePayload } from '../../services/events/raw-event.js';
import { excerpt, fileSha256, readJellystatJsonl } from './reader.js';
import {
  episodeSchema,
  itemInfoSchema,
  itemSchema,
  librarySchema,
  playbackSchema,
  seasonSchema,
  userSchema,
} from './schemas.js';
import { PLACEHOLDER_NAMES } from '../../lib/placeholder-names.js';

/**
 * Import d'un export JSONL Jellystat vers MariaDB.
 *
 * - Lecture ligne par ligne ; chaque ligne validée ; une ligne invalide est signalée sans arrêter.
 * - SIMULATION par défaut : tout est exécuté dans une transaction ANNULÉE à la fin. Le rapport est
 *   donc exactement celui qu'aurait produit l'import réel.
 * - Rien n'est écrasé : ce qui existe déjà (catalogue synchronisé, import précédent) est compté
 *   comme « déjà présent ». L'import est rejouable sans doublon (lecture identifiée par son Id Jellystat).
 * - Chaque lecture Jellystat devient une session ESTIMÉE (`jellystat_import`) :
 *   `ActivityDateInserted` = fin, début = fin − durée (Jellystat fusionnait les reprises), position
 *   ignorée (peu fiable dans l'export), ligne d'origine conservée comme événement brut `imported`.
 * - Une lecture déjà suivie en direct (recouvrement) n'est pas importée : aucun double comptage.
 * - Média disparu de Jellyfin : fiche minimale créée à partir des champs de la lecture.
 * - Audio et données du plugin Playback Reporting : hors périmètre, comptés et signalés.
 */

const ROLLBACK = Symbol('simulation');
const MATCH_TOLERANCE_MS = 2 * 60_000;
const MAX_STORED_ISSUES = 5_000;
const IN_SCOPE_ITEM_TYPES = new Set(['Movie', 'Series']);

export type ImportMode = 'dry_run' | 'apply';

export interface TableCounters {
  read: number;
  imported: number;
  existing: number;
  duplicates: number;
  outOfScope: number;
  invalid: number;
  overlapping: number;
}

export interface ImportIssue {
  lineNo: number | null;
  table: string | null;
  severity: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  excerpt?: string;
}

export interface ImportReport {
  runId: number;
  mode: ImportMode;
  file: { name: string; sha256: string; previousApplies: number };
  linesRead: number;
  invalidLines: number;
  tables: Record<string, TableCounters>;
  placeholders: { users: number; items: number };
  devicesCreated: number;
  eventsCreated: number;
  issuesByCode: Record<string, number>;
  durationMs: number;
}

const emptyCounters = (): TableCounters => ({ read: 0, imported: 0, existing: 0, duplicates: 0, outOfScope: 0, invalid: 0, overlapping: 0 });
const text = (value: string | null | undefined, max: number) => (value ? value.slice(0, max) : null);
const ascii = (value: string | null | undefined, max: number) =>
  value && value.length <= max && /^[\x20-\x7e]+$/.test(value) ? value : null;

interface Context {
  repo: ImportRepository;
  events: PlaybackEventRepository;
  sessions: PlaybackSessionRepository;
}

export class JellystatImporter {
  private report!: ImportReport;
  private issues: ImportIssue[] = [];
  private readonly items = new Map<string, KnownItem | null>();
  private readonly libraries = new Set<string>();
  private readonly seenEpisodes = new Set<string>();
  private importedAt = new Date();

  constructor(
    private readonly db: Db,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * `fileName` : nom affiché dans le rapport (par défaut celui du fichier). L'interface enregistre
   * le fichier reçu sous son empreinte et transmet ici le nom d'origine.
   */
  async run(filePath: string, mode: ImportMode, onProgress?: (lines: number) => void, fileName = basename(filePath)): Promise<ImportReport> {
    const started = this.now();
    this.importedAt = started;
    const repo = new ImportRepository(this.db);
    const sha256 = await fileSha256(filePath);
    const runId = await repo.startRun(fileName, sha256, mode, started);
    this.report = {
      runId,
      mode,
      file: { name: fileName, sha256, previousApplies: await repo.appliedRunsForFile(sha256) },
      linesRead: 0,
      invalidLines: 0,
      tables: {},
      placeholders: { users: 0, items: 0 },
      devicesCreated: 0,
      eventsCreated: 0,
      issuesByCode: {},
      durationMs: 0,
    };

    try {
      await this.db
        .transaction()
        .execute(async (trx) => {
          const context = { repo: new ImportRepository(trx), events: new PlaybackEventRepository(trx), sessions: new PlaybackSessionRepository(trx) };
          await this.processFile(filePath, context, onProgress);
          if (mode === 'dry_run') throw ROLLBACK;
        })
        .catch((error: unknown) => {
          if (error !== ROLLBACK) throw error;
        });
    } catch (error) {
      this.issue({ lineNo: null, table: null, severity: 'error', code: 'IMPORT_FAILED', message: error instanceof Error ? error.message : String(error) });
      await this.finish(repo, 'failed', started);
      throw error;
    }
    await this.finish(repo, 'success', started);
    return this.report;
  }

  private async finish(repo: ImportRepository, status: 'success' | 'failed', started: Date): Promise<void> {
    this.report.durationMs = this.now().getTime() - started.getTime();
    const stored: Insertable<ImportIssuesTable>[] = this.issues.slice(0, MAX_STORED_ISSUES).map((issue) => ({
      run_id: this.report.runId,
      line_no: issue.lineNo,
      table_name: issue.table,
      severity: issue.severity,
      code: issue.code,
      message: issue.message.slice(0, 1000),
      excerpt: issue.excerpt ?? null,
    }));
    await repo.addIssues(stored);
    await repo.finishRun(this.report.runId, status, this.report, this.now());
    this.logger.info({ runId: this.report.runId, mode: this.report.mode, status }, 'Jellystat import finished');
  }

  private counters(table: string): TableCounters {
    this.report.tables[table] ??= emptyCounters();
    return this.report.tables[table];
  }

  private issue(issue: ImportIssue): void {
    this.report.issuesByCode[issue.code] = (this.report.issuesByCode[issue.code] ?? 0) + 1;
    this.issues.push(issue);
  }

  private async processFile(filePath: string, context: Context, onProgress?: (lines: number) => void): Promise<void> {
    for await (const record of readJellystatJsonl(filePath)) {
      this.report.linesRead = record.lineNo;
      if (record.lineNo % 1000 === 0) onProgress?.(record.lineNo);

      if (record.kind === 'invalid') {
        this.report.invalidLines += 1;
        this.issue({ lineNo: record.lineNo, table: null, severity: 'error', code: 'LINE_INVALID', message: record.reason, excerpt: excerpt(record.raw) });
        continue;
      }
      if (record.kind === 'table') {
        this.counters(record.table);
        continue;
      }
      const counters = this.counters(record.table);
      counters.read += 1;
      const at = { lineNo: record.lineNo, table: record.table, raw: record.raw };
      switch (record.table) {
        case 'jf_libraries':
          await this.parse(librarySchema, record.data, at, counters, (row) => this.library(row, counters, context));
          break;
        case 'jf_library_items':
          await this.parse(itemSchema, record.data, at, counters, (row) => this.item(row, counters, context));
          break;
        case 'jf_library_seasons':
          await this.parse(seasonSchema, record.data, at, counters, (row) => this.season(row, counters, context));
          break;
        case 'jf_library_episodes':
          await this.parse(episodeSchema, record.data, at, counters, (row) => this.episode(row, at.lineNo, counters, context));
          break;
        case 'jf_users':
          await this.parse(userSchema, record.data, at, counters, (row) => this.user(row, counters, context));
          break;
        case 'jf_playback_activity':
          await this.parse(playbackSchema, record.data, at, counters, (row) => this.playback(row, record.data, at.lineNo, counters, context));
          break;
        case 'jf_item_info':
          await this.parse(itemInfoSchema, record.data, at, counters, (row) => this.itemInfo(row, counters, context));
          break;
        case 'jf_playback_reporting_plugin_data':
          counters.outOfScope += 1;
          this.issue({ lineNo: at.lineNo, table: at.table, severity: 'warning', code: 'PLUGIN_DATA_NOT_SUPPORTED', message: "Données du plugin Playback Reporting : non importées (aucune dans l'export analysé)." });
          break;
        default:
          counters.invalid += 1;
          this.issue({ lineNo: at.lineNo, table: at.table, severity: 'warning', code: 'UNKNOWN_TABLE', message: `Table inconnue « ${at.table} » : ligne ignorée.`, excerpt: excerpt(at.raw) });
      }
    }
    this.summarizeOutOfScope();
  }

  private async parse<T>(
    schema: z.ZodType<T>,
    data: unknown,
    at: { lineNo: number; table: string; raw: string },
    counters: TableCounters,
    handle: (row: T) => Promise<void>,
  ): Promise<void> {
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      counters.invalid += 1;
      const details = parsed.error.issues.map((i) => `${i.path.join('.') || '(ligne)'} : ${i.message}`).join(' ; ');
      this.issue({ lineNo: at.lineNo, table: at.table, severity: 'error', code: 'ROW_INVALID', message: details, excerpt: excerpt(at.raw) });
      return;
    }
    await handle(parsed.data);
  }

  /** Une seule entrée de rapport par catégorie hors périmètre (pas une par ligne). */
  private summarizeOutOfScope(): void {
    const items = this.report.tables['jf_library_items']?.outOfScope ?? 0;
    if (items > 0) {
      this.issue({ lineNo: null, table: 'jf_library_items', severity: 'info', code: 'OUT_OF_SCOPE_ITEMS', message: `${items} élément(s) hors périmètre non importé(s) (audio et autres types, décision D7).` });
    }
    const files = this.report.tables['jf_item_info']?.outOfScope ?? 0;
    if (files > 0) {
      this.issue({ lineNo: null, table: 'jf_item_info', severity: 'info', code: 'OUT_OF_SCOPE_FILES', message: `${files} fiche(s) de fichier sans média importé (audio hors périmètre) : non importée(s).` });
    }
  }

  // --- Catalogue ----------------------------------------------------------------------------

  private archivedAt(archived: boolean | null | undefined): Date | null {
    return archived ? this.importedAt : null;
  }

  private count(outcome: 'inserted' | 'existing', counters: TableCounters): void {
    if (outcome === 'inserted') counters.imported += 1;
    else counters.existing += 1;
  }

  private async library(row: z.infer<typeof librarySchema>, counters: TableCounters, { repo }: Context): Promise<void> {
    this.count(
      await repo.insertLibrary({
        id: row.Id,
        name: text(row.Name, 255) || 'Bibliothèque',
        collection_type: text(row.CollectionType, 50),
        primary_image_tag: ascii(row.ImageTagsPrimary, 64),
        archived_at: this.archivedAt(row.archived),
        first_seen_at: this.importedAt,
        last_synced_at: this.importedAt,
      }),
      counters,
    );
    this.libraries.add(row.Id);
  }

  private async knownItem(id: string, repo: ImportRepository): Promise<KnownItem | null> {
    if (!this.items.has(id)) this.items.set(id, await repo.findItem(id));
    return this.items.get(id) ?? null;
  }

  private async insertItem(row: Insertable<MediaItemsTable>, repo: ImportRepository): Promise<'inserted' | 'existing'> {
    const outcome = await repo.insertItem(row);
    if (outcome === 'inserted') {
      this.items.set(row.id, { type: row.type, libraryId: row.library_id ?? null, seriesId: row.series_id ?? null, seasonId: row.season_id ?? null, runtimeTicks: row.runtime_ticks ?? null });
    } else {
      this.items.delete(row.id); // relu depuis la base au besoin (fiche existante, non modifiée)
    }
    return outcome;
  }

  /** Série ou saison référencée mais inconnue : fiche minimale (contraintes d'intégrité). */
  private async ensureParent(id: string, type: 'Series' | 'Season', name: string, extra: Partial<Insertable<MediaItemsTable>>, repo: ImportRepository): Promise<KnownItem> {
    const known = await this.knownItem(id, repo);
    if (known) return known;
    await this.insertItem({ id, type, name: text(name, 500) || type, is_placeholder: 1, first_seen_at: this.importedAt, last_synced_at: this.importedAt, ...extra }, repo);
    this.report.placeholders.items += 1;
    return (await this.knownItem(id, repo)) as KnownItem;
  }

  private async item(row: z.infer<typeof itemSchema>, counters: TableCounters, { repo }: Context): Promise<void> {
    if (!IN_SCOPE_ITEM_TYPES.has(row.Type)) {
      counters.outOfScope += 1;
      return;
    }
    const libraryId = row.ParentId && this.libraries.has(row.ParentId) ? row.ParentId : null;
    this.count(
      await this.insertItem(
        {
          id: row.Id,
          type: row.Type as 'Movie' | 'Series',
          library_id: libraryId,
          name: text(row.Name, 500) || 'Sans titre',
          runtime_ticks: row.RunTimeTicks != null && row.RunTimeTicks >= 0 ? row.RunTimeTicks : null,
          production_year: row.ProductionYear != null && row.ProductionYear > 0 && row.ProductionYear < 65_536 ? row.ProductionYear : null,
          premiere_date: row.PremiereDate,
          end_date: row.EndDate,
          date_created: row.DateCreated,
          community_rating: row.CommunityRating ?? null,
          status: text(row.Status, 50),
          genres: serializePayload(row.Genres ?? []),
          image_tags: serializePayload({
            ...(row.ImageTagsPrimary ? { Primary: row.ImageTagsPrimary } : {}),
            ...(row.ImageTagsLogo ? { Logo: row.ImageTagsLogo } : {}),
            ...(row.ImageTagsThumb ? { Thumb: row.ImageTagsThumb } : {}),
            ...(row.BackdropImageTags ? { Backdrop: [row.BackdropImageTags] } : {}),
          }),
          primary_blurhash: ascii(row.PrimaryImageHash, 512),
          archived_at: this.archivedAt(row.archived),
          first_seen_at: row.DateCreated ?? this.importedAt,
          last_synced_at: this.importedAt,
        },
        repo,
      ),
      counters,
    );
  }

  private async season(row: z.infer<typeof seasonSchema>, counters: TableCounters, { repo }: Context): Promise<void> {
    const series = await this.ensureParent(row.SeriesId, 'Series', row.SeriesName ?? 'Série', {}, repo);
    this.count(
      await this.insertItem(
        {
          id: row.Id,
          type: 'Season',
          series_id: row.SeriesId,
          library_id: series.libraryId,
          name: text(row.Name, 500) || 'Saison',
          index_number: row.IndexNumber ?? null,
          archived_at: this.archivedAt(row.archived),
          first_seen_at: this.importedAt,
          last_synced_at: this.importedAt,
        },
        repo,
      ),
      counters,
    );
  }

  private async episode(row: z.infer<typeof episodeSchema>, lineNo: number, counters: TableCounters, { repo }: Context): Promise<void> {
    if (this.seenEpisodes.has(row.EpisodeId)) {
      counters.duplicates += 1;
      this.issue({ lineNo, table: 'jf_library_episodes', severity: 'info', code: 'EPISODE_LISTED_TWICE', message: `Épisode ${row.EpisodeId} présent dans deux saisons de l'export : première occurrence conservée.` });
      return;
    }
    this.seenEpisodes.add(row.EpisodeId);
    const series = await this.ensureParent(row.SeriesId, 'Series', row.SeriesName ?? 'Série', {}, repo);
    await this.ensureParent(row.SeasonId, 'Season', row.SeasonName ?? 'Saison', { series_id: row.SeriesId, library_id: series.libraryId }, repo);
    this.count(
      await this.insertItem(
        {
          id: row.EpisodeId,
          type: 'Episode',
          series_id: row.SeriesId,
          season_id: row.SeasonId,
          library_id: series.libraryId,
          name: text(row.Name, 500) || 'Épisode',
          index_number: row.IndexNumber ?? null,
          parent_index_number: row.ParentIndexNumber ?? null,
          runtime_ticks: row.RunTimeTicks != null && row.RunTimeTicks >= 0 ? row.RunTimeTicks : null,
          production_year: row.ProductionYear != null && row.ProductionYear > 0 && row.ProductionYear < 65_536 ? row.ProductionYear : null,
          premiere_date: row.PremiereDate,
          date_created: row.DateCreated,
          community_rating: row.CommunityRating ?? null,
          official_rating: text(row.OfficialRating, 50),
          primary_blurhash: ascii(row.PrimaryImageHash, 512),
          archived_at: this.archivedAt(row.archived),
          first_seen_at: row.DateCreated ?? this.importedAt,
          last_synced_at: this.importedAt,
        },
        repo,
      ),
      counters,
    );
  }

  private async user(row: z.infer<typeof userSchema>, counters: TableCounters, { repo }: Context): Promise<void> {
    this.count(
      await repo.insertUser({
        id: row.Id,
        name: text(row.Name, 255) || 'Utilisateur',
        primary_image_tag: ascii(row.PrimaryImageTag, 64),
        is_administrator: row.IsAdministrator ? 1 : 0,
        last_login_at: row.LastLoginDate,
        last_activity_at: row.LastActivityDate,
        first_seen_at: this.importedAt,
        last_synced_at: this.importedAt,
      }),
      counters,
    );
  }

  private async itemInfo(row: z.infer<typeof itemInfoSchema>, counters: TableCounters, { repo }: Context): Promise<void> {
    if (!(await this.knownItem(row.Id, repo))) {
      counters.outOfScope += 1;
      return;
    }
    this.count(
      await repo.insertFile({
        item_id: row.Id,
        path: row.Path ?? null,
        size_bytes: row.Size != null && row.Size >= 0 ? row.Size : null,
        bitrate: row.Bitrate != null && row.Bitrate >= 0 ? row.Bitrate : null,
        media_streams: serializePayload(row.MediaStreams ?? []),
        last_synced_at: this.importedAt,
      }),
      counters,
    );
  }

  // --- Lectures -----------------------------------------------------------------------------

  private async playback(row: z.infer<typeof playbackSchema>, original: unknown, lineNo: number, counters: TableCounters, context: Context): Promise<void> {
    const { repo, events, sessions } = context;
    if (await repo.sessionExistsByLegacyId(row.Id)) {
      counters.duplicates += 1;
      return;
    }

    const endedAt = row.ActivityDateInserted;
    const startedAt = new Date(endedAt.getTime() - row.PlaybackDuration * 1000);
    const isEpisode = row.EpisodeId != null;
    const itemId = row.EpisodeId ?? row.NowPlayingItemId;
    const seriesId = isEpisode ? row.NowPlayingItemId : null;
    const seasonId = isEpisode ? (row.SeasonId ?? null) : null;

    if (!(await repo.userExists(row.UserId))) {
      await repo.insertUser({ id: row.UserId, name: text(row.UserName, 255) || 'Utilisateur', first_seen_at: this.importedAt, last_synced_at: this.importedAt });
      this.report.placeholders.users += 1;
    }

    let item = await this.knownItem(itemId, repo);
    if (!item) {
      // Média disparu de Jellyfin : fiche minimale à partir des champs de la lecture.
      if (seriesId) await this.ensureParent(seriesId, 'Series', row.SeriesName ?? 'Série', {}, repo);
      if (seriesId && seasonId) await this.ensureParent(seasonId, 'Season', 'Saison', { series_id: seriesId }, repo);
      await this.insertItem(
        {
          id: itemId,
          type: isEpisode ? 'Episode' : 'Movie',
          series_id: seriesId,
          season_id: seasonId,
          name: text(row.NowPlayingItemName, 500) || PLACEHOLDER_NAMES.media,
          is_placeholder: 1,
          first_seen_at: startedAt,
          last_synced_at: this.importedAt,
        },
        repo,
      );
      this.report.placeholders.items += 1;
      item = await this.knownItem(itemId, repo);
    }
    const libraryId = item?.libraryId ?? (seriesId ? ((await this.knownItem(seriesId, repo))?.libraryId ?? null) : null);

    // Aucun double comptage avec une lecture déjà suivie en direct.
    const overlapping = await sessions.findOverlapping(
      row.UserId,
      itemId,
      new Date(startedAt.getTime() - MATCH_TOLERANCE_MS),
      new Date(endedAt.getTime() + MATCH_TOLERANCE_MS),
      'jellystat_import',
    );
    if (overlapping !== null) {
      counters.overlapping += 1;
      this.issue({ lineNo, table: 'jf_playback_activity', severity: 'info', code: 'ALREADY_TRACKED', message: `Lecture ${row.Id} déjà enregistrée par le suivi en direct (session ${overlapping}) : non importée.` });
      return;
    }

    const deviceId = row.DeviceId ? row.DeviceId.slice(0, 255) : null;
    if (deviceId) {
      const outcome = await repo.insertDevice({
        id: deviceId,
        name: text(row.DeviceName, 255),
        client: text(row.Client, 255),
        app_version: text(row.ApplicationVersion, 100),
        first_seen_at: startedAt,
        last_seen_at: endedAt,
      });
      if (outcome === 'inserted') this.report.devicesCreated += 1;
    }

    const sessionId = await repo.insertSession({
      uid: randomUUID(),
      source: 'jellystat_import',
      legacy_id: row.Id,
      user_id: row.UserId,
      item_id: itemId,
      series_id: seriesId,
      season_id: seasonId,
      library_id: libraryId,
      device_id: deviceId,
      client: text(row.Client, 255),
      app_version: text(row.ApplicationVersion, 100),
      remote_endpoint: text(row.RemoteEndPoint, 255),
      play_method: ascii(row.PlayMethod, 20),
      transcode_info: serializePayload(row.TranscodingInfo ?? null),
      started_at: startedAt,
      ended_at: endedAt,
      last_event_at: endedAt,
      state: 'ended',
      end_reason: 'imported',
      play_duration_ms: row.PlaybackDuration * 1000,
      // Jellystat note la position à la détection de la lecture, jamais ensuite : c'est le départ.
      // L'export contient des positions négatives : inconnues (colonne non signée).
      start_position_ticks: (row.PlayState?.PositionTicks ?? -1) >= 0 ? (row.PlayState?.PositionTicks ?? null) : null,
      runtime_ticks: item?.runtimeTicks ?? null,
      is_estimated: 1,
    });

    const event = normalizeEvent(
      {
        type: 'imported',
        source: 'jellystat_import',
        occurredAt: endedAt,
        receivedAt: this.importedAt,
        userId: row.UserId,
        itemId,
        deviceId,
        positionTicks: row.PlayState?.PositionTicks ?? null,
        isPaused: row.IsPaused ?? null,
        playMethod: row.PlayMethod ?? null,
        payload: original,
        sessionId,
        dedupKey: `jellystat:${row.Id}`,
      },
      this.importedAt,
    );
    if (!('error' in event) && (await events.insert(event)).status === 'inserted') this.report.eventsCreated += 1;
    counters.imported += 1;
  }
}
