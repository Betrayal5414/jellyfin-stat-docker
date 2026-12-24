import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { createAppConfig } from './app/app.config';
import { type LanguageCode, languageDefinition } from './app/core/i18n/languages';

/** Démarre l'application, une fois la langue préparée (`main.ts`). */
export async function bootstrap(language: LanguageCode): Promise<void> {
  await bootstrapApplication(App, createAppConfig(languageDefinition(language)));
}
