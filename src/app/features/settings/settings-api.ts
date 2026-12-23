import { HttpClient, HttpContext } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import type {
  BackupSettingsResponse,
  ImportUploadResponse,
  JellyfinSettingsResponse,
  JellyfinTestResponse,
  MaintenanceStatusDto,
  RestoreBackupRequest,
  SyncJobName,
  SyncRunRequestResponse,
  TestJellyfinConnectionRequest,
  UpdateBackupSettingsRequest,
  UpdateExclusionsRequest,
  UpdateExclusionsResponse,
  UpdateHistorySessionResponse,
  UpdateJellyfinSettingsRequest,
  UpdateStatsSettingsRequest,
  UpdateStatsSettingsResponse,
  UpdateSyncJobRequest,
  UpdateSyncJobResponse,
} from '@contracts';
import { firstValueFrom } from 'rxjs';
import { SILENT_ERRORS, apiUrl, handledByCaller } from '../../core/api/api';
import { gzipFile, uploadWithProgress } from '../../core/api/upload';
import { AuthService } from '../../core/auth/auth.service';

/**
 * Modifications faites depuis la page Paramètres (et le masquage d'une lecture). Les erreurs ne sont
 * pas notifiées automatiquement : chaque formulaire les affiche à côté du champ ou du bouton concerné.
 * Une session expirée renvoie toujours vers la connexion.
 */
@Service()
export class SettingsApi {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly silent = { context: new HttpContext().set(SILENT_ERRORS, true) };

  saveJellyfin(body: UpdateJellyfinSettingsRequest): Promise<JellyfinSettingsResponse> {
    return firstValueFrom(this.http.put<JellyfinSettingsResponse>(apiUrl('settings/jellyfin'), body, this.silent));
  }

  /** Teste les valeurs saisies (ou, sans corps, la configuration enregistrée). Réponse 200 même en échec. */
  testJellyfin(body: TestJellyfinConnectionRequest): Promise<JellyfinTestResponse> {
    return firstValueFrom(this.http.post<JellyfinTestResponse>(apiUrl('settings/jellyfin/test'), body, this.silent));
  }

  saveStats(body: UpdateStatsSettingsRequest): Promise<UpdateStatsSettingsResponse> {
    return firstValueFrom(this.http.put<UpdateStatsSettingsResponse>(apiUrl('settings/stats'), body, this.silent));
  }

  updateJob(name: SyncJobName, body: UpdateSyncJobRequest): Promise<UpdateSyncJobResponse> {
    return firstValueFrom(this.http.patch<UpdateSyncJobResponse>(apiUrl(`sync/jobs/${name}`), body, this.silent));
  }

  runJob(name: SyncJobName): Promise<SyncRunRequestResponse> {
    return firstValueFrom(this.http.post<SyncRunRequestResponse>(apiUrl(`sync/jobs/${name}/run`), {}, this.silent));
  }

  saveExclusions(body: UpdateExclusionsRequest): Promise<UpdateExclusionsResponse> {
    return firstValueFrom(this.http.put<UpdateExclusionsResponse>(apiUrl('settings/exclusions'), body, this.silent));
  }

  saveBackupSettings(body: UpdateBackupSettingsRequest): Promise<BackupSettingsResponse> {
    return firstValueFrom(this.http.put<BackupSettingsResponse>(apiUrl('settings/backups'), body, this.silent));
  }

  /** Lance une sauvegarde (202) ; 409 si une sauvegarde est déjà en cours ou en attente. */
  runBackup(): Promise<SyncRunRequestResponse> {
    return firstValueFrom(this.http.post<SyncRunRequestResponse>(apiUrl('backups'), {}, this.silent));
  }

  /**
   * Compresse un fichier en gzip dans le navigateur (un export Jellystat de 44 Mo devient environ
   * 3 Mo). `onProgress` reçoit la part du fichier déjà lue (0 à 1).
   */
  compress(file: Blob, onProgress: (ratio: number) => void = () => undefined): Promise<Blob> {
    return gzipFile(file, onProgress);
  }

  /**
   * Envoie un export Jellystat compressé ; la simulation démarre sur le serveur (202). Retour à la
   * connexion si la session a expiré.
   */
  uploadJellystat(body: Blob, fileName: string, onProgress: (ratio: number) => void = () => undefined): Promise<ImportUploadResponse> {
    return uploadWithProgress<ImportUploadResponse>(apiUrl('imports'), body, {
      headers: { 'Content-Type': 'application/gzip', 'X-File-Name': encodeURIComponent(fileName) },
      onProgress,
      onUnauthorized: () => this.auth.sessionExpired(),
    });
  }

  /** Lance l'import réel d'une simulation réussie (202). */
  applyImport(runId: number): Promise<SyncRunRequestResponse> {
    return firstValueFrom(this.http.post<SyncRunRequestResponse>(apiUrl(`imports/${runId}/apply`), {}, this.silent));
  }

  /** Supprime les deux fichiers d'une sauvegarde (204) ; 409 pendant l'écriture d'une sauvegarde. */
  async deleteBackup(id: string): Promise<void> {
    await firstValueFrom(this.http.delete<void>(apiUrl(`backups/${encodeURIComponent(id)}`), this.silent));
  }

  /** Adresse de téléchargement d'un des deux fichiers d'une sauvegarde. */
  backupDownloadUrl(id: string, format: 'sql' | 'jsonl'): string {
    return apiUrl(`backups/${encodeURIComponent(id)}/download?format=${format}`);
  }

  /** Lance la restauration d'une sauvegarde (202) ; son avancement se lit avec `maintenance()`. */
  restoreBackup(id: string, body: RestoreBackupRequest): Promise<SyncRunRequestResponse> {
    return firstValueFrom(this.http.post<SyncRunRequestResponse>(apiUrl(`backups/${encodeURIComponent(id)}/restore`), body, this.silent));
  }

  /** État de la maintenance (route publique) : suivi d'une restauration, même une fois la session fermée. */
  maintenance(): Promise<MaintenanceStatusDto> {
    return firstValueFrom(this.http.get<MaintenanceStatusDto>(apiUrl('maintenance'), { context: handledByCaller() }));
  }

  /** Supprime un import de la liste (204) ; les lectures importées restent. 409 pendant un import. */
  async deleteImport(id: number): Promise<void> {
    await firstValueFrom(this.http.delete<void>(apiUrl(`imports/${id}`), this.silent));
  }

  /** Masque une lecture ou la rend visible (rien n'est supprimé). */
  setSessionHidden(id: number, hidden: boolean): Promise<UpdateHistorySessionResponse> {
    return firstValueFrom(this.http.patch<UpdateHistorySessionResponse>(apiUrl(`history/${id}`), { hidden }, this.silent));
  }
}
