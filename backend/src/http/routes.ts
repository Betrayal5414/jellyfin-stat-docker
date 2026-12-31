import { Router } from 'express';
import type { AppDependencies } from '../container.js';
import { AuthController } from './controllers/auth.controller.js';
import { EventsController } from './controllers/events.controller.js';
import { HistoryController } from './controllers/history.controller.js';
import { ImagesController } from './controllers/images.controller.js';
import { ImportsController } from './controllers/imports.controller.js';
import { ItemsController } from './controllers/items.controller.js';
import { LiveController } from './controllers/live.controller.js';
import { SettingsController } from './controllers/settings.controller.js';
import { RecoveryController } from './controllers/recovery.controller.js';
import { SetupController } from './controllers/setup.controller.js';
import { StatsSettingsController } from './controllers/stats-settings.controller.js';
import { StatsController } from './controllers/stats.controller.js';
import { SyncController } from './controllers/sync.controller.js';
import { ExclusionsController } from './controllers/exclusions.controller.js';
import { BackupsController } from './controllers/backups.controller.js';
import { SystemRepository } from '../repositories/system.repository.js';
import { ImportRepository } from '../repositories/import.repository.js';
import { MediaQueryRepository } from '../repositories/media-query.repository.js';
import { StatsQueryRepository } from '../repositories/stats-query.repository.js';
import { UnwatchedMediaRepository } from '../repositories/unwatched-media.repository.js';
import { ItemDetailService } from '../services/catalog/item-detail.js';
import { UnwatchedMediaService } from '../services/catalog/unwatched-media.js';
import { SystemController } from './controllers/system.controller.js';
import { UpdatesController } from './controllers/updates.controller.js';
import { maintenanceGuard } from './middlewares/maintenance.js';
import { requireAuth } from './middlewares/require-auth.js';
import { requireCsrfHeader } from './middlewares/security.js';

/**
 * Routes de l'API (`<BASE_PATH>/api/v1`).
 * Publiques : /health, /maintenance, /auth/login, /auth/logout, le mot de passe oublié (/auth/password-reset…)
 * et l'assistant de premier lancement (/setup/status, /setup/account ; la reprise d'historique
 * /setup/history-import exige la session ouverte par la création du compte).
 * Tout le reste exige une session. Pendant une restauration, tout répond 503 sauf /health et /maintenance.
 */
export function createApiRouter(deps: AppDependencies): Router {
  const router = Router();
  const system = new SystemController(deps.config, deps.db, new SystemRepository(deps.db), deps.logger);
  const auth = new AuthController(deps.authService, deps.sessionCookie);
  const setup = new SetupController(deps.setup, deps.authService, deps.sessionCookie, deps.historyImport);
  const recovery = new RecoveryController(deps.recovery, deps.authService, deps.sessionCookie);
  // Nouvelle connexion Jellyfin : le suivi en direct repart, et le catalogue est synchronisé aussitôt.
  const settings = new SettingsController(deps.jellyfinConnection, deps.createJellyfinClient, deps.logger, async () => {
    deps.scheduler.connectionChanged();
    await deps.realtime.restart();
  });
  const events = new EventsController(deps.playbackEvents);
  const live = new LiveController(deps.realtime, deps.eventStore, deps.liveSessions);
  const history = new HistoryController(deps.playbackSessions, deps.playbackEvents, deps.statsSettings, deps.statsUpdater, deps.logger, deps.now);
  const sync = new SyncController(deps.scheduler, deps.syncRepository);
  const imports = new ImportsController(new ImportRepository(deps.db), deps.imports);
  const stats = new StatsController(deps.statsQuery);
  const mediaQuery = new MediaQueryRepository(deps.db);
  const unwatchedMedia = new UnwatchedMediaService(new UnwatchedMediaRepository(deps.db), deps.statsSettings, deps.now);
  const items = new ItemsController(mediaQuery, deps.statsQuery, new ItemDetailService(mediaQuery, new StatsQueryRepository(deps.db)), deps.mediaMerge, deps.statsUpdater, unwatchedMedia);
  const images = new ImagesController(deps.getMediaServer);
  const statsSettings = new StatsSettingsController(deps.statsSettings, deps.statWatches, deps.scheduler, deps.logger);
  const exclusions = new ExclusionsController(deps.exclusions);
  const backups = new BackupsController(deps.backups, deps.backupSettings, deps.scheduler, deps.restore);
  const authenticated = requireAuth(deps.authService, deps.sessionCookie);

  router.use(requireCsrfHeader);

  router.get('/health', system.health);
  router.get('/maintenance', backups.maintenance);
  router.use(maintenanceGuard(() => deps.restore.active));
  router.post('/auth/login', auth.login);
  router.post('/auth/logout', auth.logout);
  router.post('/auth/password-reset/verify', recovery.verifyPhrase);
  router.post('/auth/password-reset', recovery.resetPassword);
  router.get('/setup/status', setup.status);
  router.post('/setup/account', setup.createAccount);

  router.use(authenticated);
  router.get('/auth/me', auth.me);
  router.get('/setup/history-import', setup.historyImportStatus);
  router.post('/setup/history-import', setup.startHistoryImport);
  router.post('/setup/history-import/skip', setup.skipHistoryImport);
  router.put('/auth/password', auth.changePassword);
  router.get('/auth/recovery-phrase', recovery.status);
  router.post('/auth/recovery-phrase', recovery.regenerate);
  router.get('/system/info', system.info);
  const updates = new UpdatesController(deps.updates, deps.authService);
  router.get('/updates', updates.status);
  router.put('/updates/settings', updates.saveSettings);
  router.post('/updates/check', updates.check);
  router.post('/updates/install', updates.install);

  router.get('/settings/jellyfin', settings.getJellyfin);
  router.put('/settings/jellyfin', settings.updateJellyfin);
  router.post('/settings/jellyfin/test', settings.testJellyfin);
  router.get('/settings/stats', statsSettings.get);
  router.put('/settings/stats', statsSettings.update);
  router.get('/settings/exclusions', exclusions.get);
  router.put('/settings/exclusions', exclusions.update);
  router.get('/settings/backups', backups.getSettings);
  router.put('/settings/backups', backups.updateSettings);

  router.get('/events', events.list);
  router.get('/live/status', live.status);
  router.get('/live/sessions', live.sessions);
  router.get('/history', history.list);
  router.get('/history/filters', history.filters);
  // Avant `/history/:id`, qui n'accepte qu'un nombre.
  router.get('/history/watches', history.watches);
  router.post('/history/hide', history.hideMany);
  router.post('/history/delete', history.removeMany);
  router.get('/history/:id', history.detail);
  router.patch('/history/:id', history.update);
  router.delete('/history/:id', history.remove);

  router.get('/sync/status', sync.status);
  router.get('/sync/runs', sync.runs);
  router.post('/sync/jobs/:name/run', sync.run);
  router.patch('/sync/jobs/:name', sync.update);

  router.get('/backups', backups.list);
  router.post('/backups', backups.run);
  router.get('/backups/:id/download', backups.download);
  router.post('/backups/:id/restore', backups.startRestore);
  router.delete('/backups/:id', backups.remove);

  router.get('/imports', imports.list);
  router.post('/imports', imports.upload);
  router.get('/imports/:id', imports.detail);
  router.post('/imports/:id/apply', imports.apply);
  router.delete('/imports/:id', imports.remove);

  router.get('/stats/overview', stats.overview);
  router.get('/stats/top-media', stats.topMedia);
  router.get('/stats/top-users', stats.topUsers);
  router.get('/stats/top-clients', stats.topClients);
  router.get('/stats/play-methods', stats.playMethods);
  router.get('/stats/timeseries', stats.timeseries);
  router.get('/stats/heatmap', stats.heatmap);
  router.get('/stats/compare', stats.compare);
  router.get('/stats/genres', stats.genres);
  router.get('/items', items.catalog);
  router.get('/items/recently-added', items.recentlyAdded);
  router.get('/items/unwatched', items.unwatched);
  router.get('/items/:id', items.detail);
  router.get('/items/:id/episodes', items.episodes);
  router.post('/items/:id/merge', items.merge);
  router.get('/images/items/:id/:type', images.item);
  router.get('/images/users/:id', images.user);
  router.get('/users', stats.users);
  router.get('/users/:id/stats', stats.user);
  router.get('/items/:id/stats', stats.item);
  router.get('/libraries', stats.libraries);
  router.get('/libraries/:id/stats', stats.library);

  return router;
}
