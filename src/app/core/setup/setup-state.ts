import { HttpClient } from '@angular/common/http';
import { Service, inject, signal } from '@angular/core';
import type {
  CreateAccountRequest,
  CreateAccountResponse,
  HistoryImportStatusResponse,
  MaintenanceStatusDto,
  SetupStatusResponse,
  SyncRunRequestResponse,
} from '@contracts';
import { firstValueFrom } from 'rxjs';
import { apiUrl, handledByCaller } from '../api/api';
import { gzipFile, uploadWithProgress } from '../api/upload';
import { AuthService } from '../auth/auth.service';

/** Page de l'assistant de premier lancement. */
export const SETUP_PATH = '/premier-lancement';

/**
 * L'assistant reste à suivre : compte absent, connexion Jellyfin manquante (hors mode démo), ou
 * reprise de l'historique d'une autre installation ni faite ni passée.
 */
export function setupPending(status: SetupStatusResponse): boolean {
  return !status.accountCreated || (status.jellyfinRequired && !status.jellyfinConfigured) || status.historyImportPending;
}

/**
 * État de l'assistant de premier lancement (`GET /setup/status`), lu une fois puis tenu à jour par
 * l'assistant lui-même. `null` si le serveur ne répond pas : la navigation continue normalement.
 */
@Service()
export class SetupState {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly current = signal<SetupStatusResponse | null>(null);
  private pending: Promise<SetupStatusResponse | null> | null = null;

  readonly status = this.current.asReadonly();
  /**
   * Codes de secours reçus à la création du compte : l'assistant les montre (une seule fois) avant
   * l'étape Jellyfin. Vidés une fois gardés par l'utilisateur.
   */
  readonly recoveryPhrase = signal<string[] | null>(null);

  load(): Promise<SetupStatusResponse | null> {
    const known = this.current();
    if (known) return Promise.resolve(known);
    this.pending ??= firstValueFrom(this.http.get<SetupStatusResponse>(apiUrl('setup/status'), { context: handledByCaller() }))
      .then((status) => {
        this.current.set(status);
        return status;
      })
      .catch(() => null)
      .finally(() => (this.pending = null));
    return this.pending;
  }

  /** Relit l'état (bouton « Réessayer » quand le serveur ne répondait pas). */
  reload(): Promise<SetupStatusResponse | null> {
    this.current.set(null);
    return this.load();
  }

  /**
   * Crée le compte ; le serveur ouvre aussitôt une session et renvoie les codes de secours. Les
   * erreurs sont gérées par le formulaire.
   */
  async createAccount(body: CreateAccountRequest): Promise<void> {
    const session = await firstValueFrom(
      this.http.post<CreateAccountResponse>(apiUrl('setup/account'), body, { context: handledByCaller() }),
    );
    this.auth.startSession(session);
    this.recoveryPhrase.set(session.recoveryPhrase);
    // Comme le serveur : le compte créé, la reprise d'un historique devient proposée (dernière étape).
    this.current.update((status) => (status ? { ...status, accountCreated: true, historyImportPending: true } : status));
  }

  /** Connexion Jellyfin enregistrée par l'assistant. */
  markJellyfinConfigured(): void {
    this.current.update((status) => (status ? { ...status, jellyfinConfigured: true } : status));
  }

  /**
   * Envoie la sauvegarde d'une autre installation (`.sql.gz`, ou `.sql` compressé ici) ; la reprise
   * démarre sur le serveur (202), son avancement se lit avec `maintenance()`.
   */
  async startHistoryImport(file: File, onProgress: (ratio: number) => void = () => undefined): Promise<void> {
    const body = /\.gz$/i.test(file.name) ? file : await gzipFile(file);
    await uploadWithProgress<SyncRunRequestResponse>(apiUrl('setup/history-import'), body, {
      headers: { 'Content-Type': 'application/octet-stream' },
      onProgress,
      onUnauthorized: () => this.auth.sessionExpired(),
    });
  }

  /** État de la reprise, avec le message d'erreur de la dernière tentative. */
  historyImportStatus(): Promise<HistoryImportStatusResponse> {
    return firstValueFrom(this.http.get<HistoryImportStatusResponse>(apiUrl('setup/history-import'), { context: handledByCaller() }));
  }

  /** Avancement de la reprise (route publique, disponible pendant la maintenance). */
  maintenance(): Promise<MaintenanceStatusDto> {
    return firstValueFrom(this.http.get<MaintenanceStatusDto>(apiUrl('maintenance'), { context: handledByCaller() }));
  }

  /** L'utilisateur commence à zéro : l'étape n'est plus proposée. */
  async skipHistoryImport(): Promise<void> {
    await firstValueFrom(this.http.post<void>(apiUrl('setup/history-import/skip'), {}, { context: handledByCaller() }));
    this.historyImportDone();
  }

  /** Reprise faite ou passée : l'assistant est terminé. */
  historyImportDone(): void {
    this.current.update((status) => (status ? { ...status, historyImportPending: false } : status));
  }
}
