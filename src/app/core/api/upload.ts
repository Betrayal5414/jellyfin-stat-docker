import { HttpErrorResponse } from '@angular/common/http';

/** Envoi d'un fichier : adresse, en-têtes propres à l'envoi, progression et session expirée. */
export interface UploadOptions {
  headers?: Record<string, string>;
  /** Part du fichier déjà envoyée (0 à 1). */
  onProgress?: (ratio: number) => void;
  /** Réponse 401 : la session a expiré. */
  onUnauthorized?: () => void;
}

/**
 * Envoie un fichier en POST avec `XMLHttpRequest` plutôt que HttpClient : avec `withFetch()`,
 * HttpClient ne mesure pas la progression d'un envoi. Mêmes règles que les intercepteurs : en-tête
 * anti-CSRF, erreurs au format HttpErrorResponse.
 */
export function uploadWithProgress<T>(url: string, body: Blob, options: UploadOptions = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    for (const [name, value] of Object.entries(options.headers ?? {})) xhr.setRequestHeader(name, value);
    xhr.setRequestHeader('X-Requested-With', 'jellyfin-stat');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () => {
      let data: unknown = null;
      try {
        data = xhr.responseText ? (JSON.parse(xhr.responseText) as unknown) : null;
      } catch {
        // Réponse non JSON (proxy) : le statut suffit.
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data as T);
        return;
      }
      if (xhr.status === 401) options.onUnauthorized?.();
      reject(new HttpErrorResponse({ status: xhr.status, statusText: xhr.statusText, error: data, url }));
    };
    xhr.onerror = () => reject(new HttpErrorResponse({ status: 0, statusText: $localize`Erreur réseau`, url }));
    xhr.send(body);
  });
}

/**
 * Compresse un fichier en gzip dans le navigateur. `onProgress` reçoit la part du fichier déjà lue
 * (0 à 1).
 */
export function gzipFile(file: Blob, onProgress: (ratio: number) => void = () => undefined): Promise<Blob> {
  let read = 0;
  const counter = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      read += chunk.byteLength;
      onProgress(file.size === 0 ? 1 : read / file.size);
      controller.enqueue(chunk);
    },
  });
  return new Response(file.stream().pipeThrough(counter).pipeThrough(new CompressionStream('gzip'))).blob();
}
