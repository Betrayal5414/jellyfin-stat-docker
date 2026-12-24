import { Component, type ElementRef, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { FormField, FormRoot, form, minLength, pattern, required } from '@angular/forms/signals';
import type { JellyfinTestResponse } from '@contracts';
import { Button } from '@openng/optimus-ui/button';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Message } from '@openng/optimus-ui/message';
import { apiErrorMessage, translatedMessage } from '../../../core/api/api';
import { SetupState } from '../../../core/setup/setup-state';
import { SettingsApi } from '../../settings/settings-api';
import { FloatLabel } from '@openng/optimus-ui/floatlabel';

const URL_PATTERN = /^https?:\/\/\S+$/i;

/**
 * Étape 2 de l'assistant : adresse de Jellyfin et clé API. « Enregistrer » teste d'abord la
 * connexion : en cas d'échec, l'erreur s'affiche et rien n'est enregistré (« Enregistrer sans
 * tester » reste possible, par exemple si Jellyfin est momentanément arrêté).
 */
@Component({
  selector: 'app-setup-jellyfin-form',
  imports: [FormRoot, FormField, Button, InputText, Message, FloatLabel],
  templateUrl: './setup-jellyfin-form.html',
  styleUrl: './setup-jellyfin-form.css',
})
export class SetupJellyfinForm {
  private readonly api = inject(SettingsApi);
  private readonly setup = inject(SetupState);

  /** Mode démonstration : l'étape peut être passée. */
  readonly optional = input(false);
  /** Connexion enregistrée, ou étape passée. */
  readonly done = output<void>();

  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly failedTest = signal<string | null>(null);
  protected readonly testResult = signal<Extract<JellyfinTestResponse, { ok: true }> | null>(null);

  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  constructor() {
    // L'étape remplace le formulaire du compte : le focus suit (sinon il retombe en haut de page).
    afterNextRender(() => this.title().nativeElement.focus());
  }

  private readonly model = signal({ url: '', apiKey: '' });
  protected readonly connectionForm = form(
    this.model,
    (path) => {
      required(path.url, { when: ({ state }) => state.touched() });
      pattern(path.url, URL_PATTERN);
      required(path.apiKey, { when: ({ state }) => state.touched() });
      minLength(path.apiKey, 16);
    },
    { submission: { action: () => this.save(true) } },
  );

  protected showError(field: 'url' | 'apiKey'): boolean {
    const state = this.connectionForm[field]();
    return state.touched() && state.invalid();
  }

  /** Enregistre sans test préalable (après un test en échec). */
  protected saveWithoutTest(): void {
    void this.save(false);
  }

  private values(): { url: string; apiKey: string } {
    const { url, apiKey } = this.model();
    return { url: url.trim(), apiKey: apiKey.trim() };
  }

  private async save(withTest: boolean): Promise<void> {
    this.serverError.set(null);
    this.failedTest.set(null);
    this.testResult.set(null);
    this.saving.set(true);
    try {
      const values = this.values();
      if (withTest) {
        const result = await this.api.testJellyfin(values);
        if (!result.ok) {
          this.failedTest.set(translatedMessage(result.error));
          return;
        }
        this.testResult.set(result);
      }
      await this.api.saveJellyfin(values);
      this.setup.markJellyfinConfigured();
      this.done.emit();
    } catch (error) {
      this.serverError.set(apiErrorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }
}
