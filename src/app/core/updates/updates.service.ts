import { HttpClient, HttpContext } from '@angular/common/http';
import { Service, computed, inject, signal } from '@angular/core';
import type { UpdateSettingsRequest, UpdateStatusResponse } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { firstValueFrom } from 'rxjs';
import { SILENT_ERRORS, apiUrl } from '../api/api';

/** Dernière version déjà signalée par une notification (une seule fois par version). */
export const UPDATE_NOTIFIED_KEY = 'jfs-update-notified';

function readNotified(): string | null {
  try {
    return localStorage.getItem(UPDATE_NOTIFIED_KEY);
  } catch {
    return null;
  }
}

function writeNotified(version: string): void {
  try {
    localStorage.setItem(UPDATE_NOTIFIED_KEY, version);
  } catch {
    // Pas de stockage : la notification reviendra au prochain chargement, sans gêne.
  }
}

/**
 * Mises à jour proposées par l'application (phase 27) : état partagé par la barre haute (pastille) et
 * Paramètres → À propos. Une notification signale une nouvelle version, une seule fois par version.
 */
@Service()
export class UpdatesService {
  private readonly http = inject(HttpClient);
  private readonly messages = inject(MessageService);
  private readonly silent = { context: new HttpContext().set(SILENT_ERRORS, true) };

  /** Dernier état lu ; `null` tant qu'il n'a pas été lu (ou s'il est illisible). */
  readonly status = signal<UpdateStatusResponse | null>(null);
  readonly updateAvailable = computed(() => this.status()?.updateAvailable ?? false);
  readonly latestVersion = computed(() => this.status()?.latest?.version ?? null);

  private apply(status: UpdateStatusResponse): UpdateStatusResponse {
    this.status.set(status);
    const version = status.latest?.version;
    if (status.updateAvailable && version && readNotified() !== version) {
      writeNotified(version);
      this.messages.add({
        severity: 'info',
        summary: $localize`Version ${version}:version: disponible`,
        detail: $localize`Paramètres → À propos pour lire ses nouveautés et la mettre à jour.`,
        life: 10_000,
      });
    }
    return status;
  }

  /** Relit l'état ; une erreur (serveur qui redémarre, session expirée) est sans effet. */
  async refresh(): Promise<UpdateStatusResponse | null> {
    try {
      return this.apply(await firstValueFrom(this.http.get<UpdateStatusResponse>(apiUrl('updates'), this.silent)));
    } catch {
      return null;
    }
  }

  async saveSettings(body: UpdateSettingsRequest): Promise<UpdateStatusResponse> {
    return this.apply(await firstValueFrom(this.http.put<UpdateStatusResponse>(apiUrl('updates/settings'), body, this.silent)));
  }

  async check(): Promise<UpdateStatusResponse> {
    return this.apply(await firstValueFrom(this.http.post<UpdateStatusResponse>(apiUrl('updates/check'), {}, this.silent)));
  }

  async install(password: string): Promise<UpdateStatusResponse> {
    return this.apply(await firstValueFrom(this.http.post<UpdateStatusResponse>(apiUrl('updates/install'), { password }, this.silent)));
  }
}
