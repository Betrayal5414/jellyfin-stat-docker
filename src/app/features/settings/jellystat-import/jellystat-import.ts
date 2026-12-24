import { DatePipe, formatDate } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, LOCALE_ID, computed, inject, signal } from '@angular/core';
import type { ImportListResponse, ImportRunDto } from '@contracts';
import { ConfirmationService, type MenuItem, MessageService } from '@openng/optimus-ui/api';
import { ButtonDirective, ButtonIcon } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { FileUpload, type FileUploadHandlerEvent } from '@openng/optimus-ui/fileupload';
import { Menu } from '@openng/optimus-ui/menu';
import { Message } from '@openng/optimus-ui/message';
import { ProgressBar } from '@openng/optimus-ui/progressbar';
import { Tag } from '@openng/optimus-ui/tag';
import { apiErrorMessage, apiUrl } from '../../../core/api/api';
import { confirmDanger } from '../../../core/confirm/confirm-danger';
import { pollWhileVisible } from '../../../core/polling/poll-while-visible';
import { ImportDialog } from '../import-dialog/import-dialog';
import { ImportReport, reportSummary } from '../import-report/import-report';
import { SettingsApi } from '../settings-api';
import { DATE_TIME_FORMAT } from '../../../shared/pipes/format';
import { activeLocale } from '../../../core/i18n/active-language';

export const IMPORT_MODE_LABELS: Record<ImportRunDto['mode'], string> = { dry_run: $localize`Simulation`, apply: $localize`Import` };
export const IMPORT_STATUS: Record<ImportRunDto['status'], { label: string; severity: 'info' | 'success' | 'danger' }> = {
  running: { label: $localize`En cours`, severity: 'info' },
  success: { label: $localize`Réussi`, severity: 'success' },
  failed: { label: $localize`Échec`, severity: 'danger' },
};

/**
 * Imports à afficher : une simulation suivie d'un import réussi du même fichier (même empreinte)
 * est masquée, son récapitulatif ayant déjà été montré dans la boîte de dialogue. Les simulations
 * sans import, ou dont l'import a échoué, restent visibles (avec « Importer »). Affichage seulement :
 * rien n'est supprimé en base.
 */
export function visibleImports(items: readonly ImportRunDto[]): ImportRunDto[] {
  const imported = new Map<string, number>();
  for (const run of items) {
    const sha = run.report?.file.sha256;
    if (run.mode === 'apply' && run.status === 'success' && sha) imported.set(sha, Math.max(imported.get(sha) ?? 0, run.id));
  }
  return items.filter((run) => {
    const sha = run.report?.file.sha256;
    if (run.mode !== 'dry_run' || !sha) return true;
    const applied = imported.get(sha);
    return applied === undefined || applied < run.id;
  });
}

/**
 * Imports à supprimer avec une ligne de la liste : la ligne, et pour un import réussi les simulations
 * du même fichier qu'il masque (entre l'import réussi précédent de ce fichier et lui). Sans cela,
 * supprimer l'import ferait réapparaître sa simulation.
 */
export function importRunsToDelete(run: ImportRunDto, items: readonly ImportRunDto[]): number[] {
  const sha = run.report?.file.sha256;
  if (run.mode !== 'apply' || run.status !== 'success' || !sha) return [run.id];
  const sameFile = items.filter((item) => item.report?.file.sha256 === sha && item.id < run.id);
  const previous = Math.max(0, ...sameFile.filter((item) => item.mode === 'apply' && item.status === 'success').map((item) => item.id));
  return [...sameFile.filter((item) => item.mode === 'dry_run' && item.id > previous).map((item) => item.id), run.id];
}

/** Taille maximale d'un export choisi (le serveur accepte 2 Go décompressés). */
export const MAX_EXPORT_BYTES = 2 * 1024 * 1024 * 1024;

/**
 * Imports Jellystat (onglet Données) : choix de l'export avec `p-fileupload`, puis boîte de dialogue
 * (compression, envoi, simulation, récapitulatif, import). La liste garde l'historique des
 * simulations et des imports ; une simulation encore importable peut l'être depuis la liste. Une
 * ligne peut être supprimée de la liste (les lectures importées restent). Toucher une ligne déplie son
 * rapport ; ses actions sont dans un menu ⋮.
 */
@Component({
  selector: 'app-jellystat-import',
  imports: [DatePipe, ButtonDirective, ButtonIcon, Card, FileUpload, Menu, Message, ProgressBar, Tag, ImportDialog, ImportReport],
  templateUrl: './jellystat-import.html',
  styleUrl: './jellystat-import.css',
})
export class JellystatImport {
  protected readonly dateTimeFormat = DATE_TIME_FORMAT;
  private readonly api = inject(SettingsApi);
  private readonly messages = inject(MessageService);
  private readonly confirmation = inject(ConfirmationService);
  private readonly locale = inject(LOCALE_ID);

  protected readonly imports = httpResource<ImportListResponse>(() => apiUrl('imports'));
  /** Une seule ligne par fichier : la simulation d'un fichier ensuite importé n'est plus affichée. */
  protected readonly rows = computed(() => visibleImports(this.imports.value()?.items ?? []));
  protected readonly current = computed(() => this.imports.value()?.current ?? null);
  /** Fichier en cours de traitement dans la boîte de dialogue. */
  protected readonly dialogFile = signal<File | null>(null);
  protected readonly busy = computed(() => this.current() !== null || this.dialogFile() !== null || this.rows().some((run) => run.status === 'running'));
  protected readonly applying = signal<number | null>(null);
  /** Import en cours de suppression de la liste. */
  protected readonly removing = signal<number | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly maxBytes = MAX_EXPORT_BYTES;

  /** Avancement de l'import en cours (0 à 100), `null` s'il est inconnu. */
  protected readonly currentPercent = computed(() => {
    const current = this.current();
    if (!current?.totalLines) return null;
    return Math.min(100, Math.round((current.linesRead / current.totalLines) * 100));
  });
  protected readonly currentText = computed(() => {
    const current = this.current();
    if (!current) return '';
    const lines = current.linesRead.toLocaleString(activeLocale());
    const file = current.fileName;
    const progress = current.totalLines
      ? $localize`${lines}:read: lignes sur ${current.totalLines.toLocaleString(activeLocale())}:total:`
      : $localize`${lines}:read: lignes`;
    return current.mode === 'dry_run'
      ? $localize`Simulation de ${file}:file: en cours : ${progress}:progress:`
      : $localize`Import de ${file}:file: en cours : ${progress}:progress:`;
  });

  /** Rapports dépliés dans la liste. */
  protected readonly opened = signal<ReadonlySet<number>>(new Set());
  /** Menu ⋮ de la liste : ses éléments, et l'import dont il est ouvert (`aria-expanded`). */
  protected readonly menuItems = signal<MenuItem[]>([]);
  protected readonly menuFor = signal<number | null>(null);
  protected pendingMenu: number | null = null;

  constructor() {
    pollWhileVisible(() => {
      if (this.current() !== null || this.rows().some((run) => run.status === 'running')) this.imports.reload();
    }, 2000);
  }

  /** Fichier choisi dans `p-fileupload` : la boîte de dialogue prend le relais. */
  protected choose(event: FileUploadHandlerEvent, uploader: FileUpload): void {
    const [file] = event.files;
    uploader.clear();
    if (!file) return;
    this.error.set(null);
    this.dialogFile.set(file);
  }

  protected afterDialog(): void {
    this.imports.reload();
  }

  /** Date et heure courtes d'un import, pour les noms d'accessibilité. */
  private startedAt(run: ImportRunDto): string {
    return formatDate(run.startedAt, 'dd/MM/yyyy HH:mm', this.locale);
  }

  protected reportToggleLabel(open: boolean, run: ImportRunDto): string {
    const mode = this.modeLabel(run);
    const date = this.startedAt(run);
    return open ? $localize`Masquer le rapport : ${mode}:mode: du ${date}:date:` : $localize`Afficher le rapport : ${mode}:mode: du ${date}:date:`;
  }

  protected actionsLabel(run: ImportRunDto): string {
    return $localize`Actions : ${this.modeLabel(run)}:mode: de ${run.fileName}:file: du ${this.startedAt(run)}:date:`;
  }

  protected reportLabel(run: ImportRunDto): string {
    return $localize`Rapport : ${this.modeLabel(run)}:mode: de ${run.fileName}:file:`;
  }

  protected async apply(run: ImportRunDto): Promise<void> {
    this.error.set(null);
    this.applying.set(run.id);
    try {
      await this.api.applyImport(run.id);
      this.messages.add({ severity: 'info', summary: $localize`Import Jellystat`, detail: $localize`Import lancé.`, life: 4000 });
    } catch (error) {
      this.error.set(apiErrorMessage(error));
    } finally {
      this.applying.set(null);
      this.imports.reload();
    }
  }

  /** Supprime une ligne de la liste (et les simulations qu'elle masque), après confirmation. */
  protected async remove(run: ImportRunDto): Promise<void> {
    const when = formatDate(run.startedAt, DATE_TIME_FORMAT, this.locale);
    const file = run.fileName;
    const report =
      run.mode === 'apply'
        ? $localize`Le rapport de l’import de ${file}:file: du ${when}:date: sera retiré de la liste.`
        : $localize`Le rapport de la simulation de ${file}:file: du ${when}:date: sera retiré de la liste.`;
    const message =
      run.mode === 'apply' && run.status === 'success'
        ? `${report} ${$localize`Les lectures importées restent dans l’historique et les statistiques.`}`
        : run.canApply
          ? `${report} ${$localize`Le fichier envoyé sera effacé : il faudra le renvoyer pour l’importer.`}`
          : report;
    if (!(await confirmDanger(this.confirmation, $localize`Retirer cet import de la liste ?`, message, $localize`Retirer`))) return;
    this.error.set(null);
    this.removing.set(run.id);
    try {
      for (const id of importRunsToDelete(run, this.imports.value()?.items ?? [])) await this.api.deleteImport(id);
      this.messages.add({ severity: 'success', summary: $localize`Import Jellystat`, detail: $localize`Import retiré de la liste.`, life: 3000 });
    } catch (error) {
      this.error.set(apiErrorMessage(error));
    } finally {
      this.removing.set(null);
      this.imports.reload();
    }
  }

  protected toggle(id: number): void {
    this.opened.update((opened) => {
      const next = new Set(opened);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /** Menu ⋮ : importer (simulation encore importable), retirer de la liste. */
  protected openMenu(event: Event, run: ImportRunDto, menu: Menu): void {
    this.menuItems.set([
      ...(run.canApply ? [{ label: $localize`Importer`, icon: 'ti ti-database-import', command: () => void this.apply(run) }, { separator: true }] : []),
      { label: $localize`Retirer de la liste`, icon: 'ti ti-trash', command: () => void this.remove(run) },
    ]);
    this.pendingMenu = run.id;
    menu.toggle(event);
  }

  protected modeLabel(run: ImportRunDto): string {
    return IMPORT_MODE_LABELS[run.mode];
  }

  protected statusOf(run: ImportRunDto): (typeof IMPORT_STATUS)[ImportRunDto['status']] {
    return IMPORT_STATUS[run.status];
  }

  protected summary(run: ImportRunDto): string {
    return reportSummary(run.report);
  }
}
