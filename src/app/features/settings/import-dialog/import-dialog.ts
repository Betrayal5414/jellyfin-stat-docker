import { HttpClient, HttpContext } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import type { ImportListResponse, ImportRunDto } from '@contracts';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { Message } from '@openng/optimus-ui/message';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { firstValueFrom } from 'rxjs';
import { SILENT_ERRORS, apiErrorCode, apiErrorMessage, apiUrl } from '../../../core/api/api';
import { formatBytes } from '../../../shared/pipes/format';
import { ProgressSteps } from '../../../shared/ui/progress-steps/progress-steps';
import { ImportReport, reportSummary } from '../import-report/import-report';
import { SettingsApi } from '../settings-api';

/** Étapes de la boîte, dans l'ordre ; `done` : import terminé. */
export const IMPORT_STAGES = ['compressing', 'sending', 'simulating', 'ready', 'importing', 'done'] as const;
export type ImportStage = (typeof IMPORT_STAGES)[number];

/** Intervalle de relecture de l'avancement de la simulation et de l'import. */
export const SIMULATION_POLL_MS = 1000;

/** Libellés du stepper, un par étape (`done` n'en a pas : toutes les étapes sont terminées). */
const STEP_LABELS = ['Compression', 'Envoi', 'Simulation', 'Vérification', 'Import'] as const;

/**
 * Boîte de dialogue d'import Jellystat, ouverte dès qu'un fichier est choisi. Un stepper Optimus
 * suit les cinq étapes : compression et envoi (barre de progression), simulation (lignes traitées),
 * vérification du récapitulatif, puis import (lignes traitées). La boîte peut être fermée pendant
 * l'import, qui continue et reste visible dans la liste ; « Annuler » à la vérification la ferme
 * (la simulation reste importable depuis la liste pendant 7 jours).
 */
@Component({
  selector: 'app-import-dialog',
  imports: [Button, Dialog, Message, ProgressBar, ProgressSteps, ImportReport],
  templateUrl: './import-dialog.html',
  styleUrl: './import-dialog.css',
})
export class ImportDialog {
  private readonly api = inject(SettingsApi);
  private readonly http = inject(HttpClient);

  /** Fichier choisi ; la boîte est ouverte tant qu'il est défini. */
  readonly file = model<File | null>(null);
  /** La liste des imports est à relire (import lancé, puis terminé). */
  readonly imported = output<void>();
  /** Import réel terminé avec succès (l'assistant de premier lancement se termine à la fermeture). */
  readonly succeeded = output<void>();
  /** Libellé du bouton qui ferme la boîte une fois l'import terminé. */
  readonly doneLabel = input('Fermer');

  protected readonly stage = signal<ImportStage>('compressing');
  protected readonly failed = signal(false);
  protected readonly ratio = signal(0);
  protected readonly linesRead = signal(0);
  protected readonly totalLines = signal<number | null>(null);
  /** Simulation réussie (récapitulatif affiché à la vérification). */
  protected readonly run = signal<ImportRunDto | null>(null);
  /** Import réel terminé. */
  protected readonly applied = signal<ImportRunDto | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly applying = signal(false);
  /** Numéro de passage : une boîte fermée puis rouverte ignore les réponses de l'ancien passage. */
  private attempt = 0;

  protected readonly visible = computed(() => this.file() !== null);
  protected readonly fileLabel = computed(() => {
    const file = this.file();
    return file ? `${file.name} (${formatBytes(file.size)})` : '';
  });
  /** Compression ou envoi : la boîte ne peut pas être fermée. */
  protected readonly busy = computed(() => !this.failed() && (this.stage() === 'compressing' || this.stage() === 'sending'));
  /** Une barre de progression est affichée. */
  protected readonly inProgress = computed(() => !this.failed() && ['compressing', 'sending', 'simulating', 'importing'].includes(this.stage()));
  protected readonly stepLabels = STEP_LABELS;
  /** Étape en cours du stepper (au-delà de la dernière une fois l'import terminé). */
  protected readonly stageIndex = computed(() => IMPORT_STAGES.indexOf(this.stage()));
  /** Valeur de la barre (0 à 100) ; `null` : avancement inconnu (barre animée). */
  protected readonly percent = computed<number | null>(() => {
    const stage = this.stage();
    if (stage === 'compressing' || stage === 'sending') return Math.round(this.ratio() * 100);
    if (stage === 'simulating' || stage === 'importing') {
      const total = this.totalLines();
      return total ? Math.min(100, Math.round((this.linesRead() / total) * 100)) : null;
    }
    return null;
  });
  protected readonly progressText = computed(() => {
    const stage = this.stage();
    if (stage === 'simulating' || stage === 'importing') {
      const total = this.totalLines();
      const read = this.linesRead().toLocaleString('fr-FR');
      const lines = total ? `${read} lignes sur ${total.toLocaleString('fr-FR')}` : `${read} lignes`;
      return stage === 'simulating' ? `Simulation : ${lines} · rien n’est encore enregistré` : `Import : ${lines}`;
    }
    return `${this.percent() ?? 0} %`;
  });
  protected readonly summary = computed(() => reportSummary(this.run()?.report ?? null));
  protected readonly appliedSummary = computed(() => reportSummary(this.applied()?.report ?? null));

  constructor() {
    effect(() => {
      const file = this.file();
      if (file) untracked(() => void this.start(file));
    });
    inject(DestroyRef).onDestroy(() => (this.attempt += 1));
  }

  protected close(): void {
    this.attempt += 1;
    this.file.set(null);
  }

  /** Lance l'import réel et suit son avancement ; la boîte reste ouverte (elle peut être fermée). */
  protected async apply(): Promise<void> {
    const run = this.run();
    const sha256 = run?.report?.file.sha256;
    if (!run || !sha256) return;
    const attempt = this.attempt;
    const live = () => attempt === this.attempt;
    this.applying.set(true);
    this.error.set(null);
    try {
      await this.api.applyImport(run.id);
    } catch (error) {
      if (live()) this.error.set(apiErrorMessage(error));
      return;
    } finally {
      this.applying.set(false);
    }
    this.imported.emit();
    if (!live()) return;
    this.stage.set('importing');
    this.linesRead.set(0);
    this.totalLines.set(null);
    try {
      const result = await this.waitForRun(sha256, 'apply', run.id, live);
      if (!result || !live()) return;
      this.applied.set(result);
      this.imported.emit();
      if (result.status === 'success') {
        this.stage.set('done');
        this.succeeded.emit();
      } else {
        this.fail('L’import a échoué : rien n’a été enregistré. Détail dans la liste des imports.');
      }
    } catch (error) {
      if (live()) this.fail(apiErrorMessage(error));
    }
  }

  private async start(file: File): Promise<void> {
    const attempt = ++this.attempt;
    const live = () => attempt === this.attempt;
    this.stage.set('compressing');
    this.failed.set(false);
    this.ratio.set(0);
    this.linesRead.set(0);
    this.totalLines.set(null);
    this.run.set(null);
    this.applied.set(null);
    this.error.set(null);
    try {
      const body = await this.api.compress(file, (ratio) => live() && this.ratio.set(ratio));
      if (!live()) return;
      this.stage.set('sending');
      this.ratio.set(0);
      const { sha256 } = await this.api.uploadJellystat(body, file.name, (ratio) => live() && this.ratio.set(ratio));
      if (!live()) return;
      this.stage.set('simulating');
      const run = await this.waitForRun(sha256, 'dry_run', 0, live);
      if (!run || !live()) return;
      this.run.set(run);
      if (run.status === 'success') {
        this.stage.set('ready');
      } else {
        this.fail('La simulation a échoué : le fichier n’est peut-être pas un export Jellystat. Détail dans la liste des imports.');
      }
    } catch (error) {
      if (!live()) return;
      this.fail(apiErrorCode(error) === 'CONFLICT' ? 'Un import est déjà en cours : attendez sa fin.' : apiErrorMessage(error));
    }
  }

  private fail(message: string): void {
    this.failed.set(true);
    this.error.set(message);
  }

  /**
   * Relit les imports jusqu'à la fin du passage (`mode`) du fichier envoyé, postérieur à `afterId`
   * (un fichier déjà importé a d'anciens passages terminés), en suivant les lignes traitées.
   */
  private async waitForRun(sha256: string, mode: ImportRunDto['mode'], afterId: number, live: () => boolean): Promise<ImportRunDto | null> {
    while (live()) {
      const list = await firstValueFrom(this.http.get<ImportListResponse>(apiUrl('imports'), { context: new HttpContext().set(SILENT_ERRORS, true) }));
      const run = list.items.find((item) => item.mode === mode && item.id > afterId && item.report?.file.sha256 === sha256 && item.status !== 'running');
      if (run && list.current === null) return run;
      if (list.current?.mode === mode) {
        this.linesRead.set(list.current.linesRead);
        this.totalLines.set(list.current.totalLines);
      }
      await new Promise((resolve) => setTimeout(resolve, SIMULATION_POLL_MS));
    }
    return null;
  }
}
