import { DatePipe, formatDate } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, LOCALE_ID, computed, effect, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import type { BackupDto, BackupFrequency, BackupListResponse } from '@contracts';
import { ConfirmationService, MessageService, type MenuItem } from '@openng/optimus-ui/api';
import { Button, ButtonDirective, ButtonIcon, ButtonLabel } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { FloatLabelModule } from '@openng/optimus-ui/floatlabel';
import { InputNumber } from '@openng/optimus-ui/inputnumber';
import { Menu } from '@openng/optimus-ui/menu';
import { Message } from '@openng/optimus-ui/message';
import { Select } from '@openng/optimus-ui/select';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { TableModule } from '@openng/optimus-ui/table';
import { Tag } from '@openng/optimus-ui/tag';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import { apiErrorCode, apiErrorMessage, apiUrl, restoreErrorText } from '../../../core/api/api';
import { confirmDanger } from '../../../core/confirm/confirm-danger';
import { pollWhileVisible } from '../../../core/polling/poll-while-visible';
import { DATE_TIME_FORMAT, LONG_DATE_TIME_FORMAT, formatBytes } from '../../../shared/pipes/format';
import { RestoreDialog } from '../restore-dialog/restore-dialog';
import { phoneLayout, stackedLayout } from '../../../core/responsive/media-query';
import { SettingsApi } from '../settings-api';

export const FREQUENCY_OPTIONS: { label: string; value: BackupFrequency }[] = [
  { label: $localize`Chaque nuit`, value: 'daily' },
  { label: $localize`Chaque semaine (le lundi)`, value: 'weekly' },
  { label: $localize`Chaque mois (le 1er)`, value: 'monthly' },
];

export const BACKUP_HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => ({ label: `${hour} h`, value: hour }));

/** Taille totale d'une sauvegarde (ses fichiers présents). */
export function backupSize(backup: Pick<BackupDto, 'sql' | 'jsonl'>): number {
  return (backup.sql?.sizeBytes ?? 0) + (backup.jsonl?.sizeBytes ?? 0);
}

/** Détail des fichiers : « SQL 4,8 Mo · JSONL 5,3 Mo », un format absent étant signalé. */
export function backupFilesText(backup: Pick<BackupDto, 'sql' | 'jsonl'>): string {
  const part = (label: string, file: BackupDto['sql']) => (file ? `${label} ${formatBytes(file.sizeBytes)}` : $localize`${label}:format: absent`);
  return `${part('SQL', backup.sql)} · ${part('JSONL', backup.jsonl)}`;
}

/**
 * Sauvegardes (onglet Données) : fréquence, heure et nombre de sauvegardes gardées, lancement
 * immédiat, puis une ligne par sauvegarde présente sur le serveur. « Télécharger » propose le
 * fichier SQL ou le JSONL ; le menu ⋮ propose de restaurer (fenêtre `app-restore-dialog`) ou de
 * supprimer (sur téléphone et tablette, un seul menu ⋮ réunit tout). Un échec de sauvegarde ou de restauration s'affiche au-dessus de la liste.
 */
@Component({
  selector: 'app-backup-settings',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    Button,
    ButtonDirective,
    ButtonIcon,
    ButtonLabel,
    Card,
    FloatLabelModule,
    InputNumber,
    Menu,
    Message,
    RestoreDialog,
    Select,
    Skeleton,
    TableModule,
    Tag,
    Tooltip,
  ],
  templateUrl: './backup-settings.html',
  styleUrl: './backup-settings.css',
})
export class BackupSettings {
  /** Noms des boutons d'une sauvegarde : « Actions sur la sauvegarde du 23/11/2026 à 03:00 »… */
  protected backupLabel(kind: 'actions' | 'download' | 'more', backup: BackupDto): string {
    const when = this.when(backup);
    if (kind === 'download') return $localize`Télécharger la sauvegarde du ${when}:date:`;
    if (kind === 'more') return $localize`Autres actions sur la sauvegarde du ${when}:date:`;
    return $localize`Actions sur la sauvegarde du ${when}:date:`;
  }

  protected readonly restoreError = restoreErrorText;
  protected readonly dateTimeFormat = DATE_TIME_FORMAT;
  protected readonly longDateTimeFormat = LONG_DATE_TIME_FORMAT;
  private readonly api = inject(SettingsApi);
  private readonly messages = inject(MessageService);
  private readonly confirmation = inject(ConfirmationService);
  private readonly locale = inject(LOCALE_ID);

  protected readonly backups = httpResource<BackupListResponse>(() => apiUrl('backups'));
  protected readonly form = new FormGroup({
    frequency: new FormControl<BackupFrequency>('daily', { nonNullable: true }),
    hour: new FormControl<number>(3, { nonNullable: true }),
    retention: new FormControl<number | null>(5, [Validators.required, Validators.min(1), Validators.max(60)]),
  });

  /** Téléphone : champs et boutons sur toute la largeur. */
  protected readonly phone = phoneLayout();
  /** Téléphone et tablette : des listes remplacent les tableaux. */
  protected readonly stacked = stackedLayout();
  protected readonly frequencyOptions = FREQUENCY_OPTIONS;
  protected readonly hourOptions = BACKUP_HOUR_OPTIONS;
  protected readonly items = computed(() => this.backups.value()?.items ?? []);
  protected readonly job = computed(() => this.backups.value()?.job ?? null);
  protected readonly lastFailure = computed(() => this.backups.value()?.lastFailure ?? null);
  /** Dernière restauration en échec (la réussite se lit sur la page de connexion). */
  protected readonly restoreFailure = computed(() => {
    const restore = this.backups.value()?.restore;
    return restore?.state === 'failed' ? restore : null;
  });
  protected readonly databaseName = computed(() => this.backups.value()?.databaseName ?? '');
  protected readonly busy = computed(() => {
    const job = this.job();
    return (job?.running ?? false) || (job?.queued ?? false);
  });
  /** État des sauvegardes, en étiquette dans l'en-tête : en cours, dernier échec, ou disponibles. */
  protected readonly stateTag = computed(() => {
    if (!this.backups.hasValue()) return null;
    if (this.busy()) return { value: $localize`En cours`, severity: 'info' } as const;
    if (this.lastFailure()) return { value: $localize`Échec`, severity: 'danger' } as const;
    return this.items().length > 0 ? ({ value: $localize`Disponible`, severity: 'success' } as const) : null;
  });
  protected readonly saving = signal(false);
  protected readonly starting = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Sauvegarde en cours de suppression. */
  protected readonly removing = signal<string | null>(null);
  /** Sauvegarde à restaurer (fenêtre ouverte). */
  protected readonly restoring = signal<BackupDto | null>(null);

  /** Éléments du menu ouvert (téléchargement ou actions) et son déclencheur (`aria-expanded`). */
  protected readonly menuItems = signal<MenuItem[]>([]);
  protected readonly openKey = signal<string | null>(null);
  private pendingKey: string | null = null;
  /** Réglages chargés dans le formulaire : une actualisation de la liste n'écrase pas la saisie. */
  private loaded = false;

  constructor() {
    effect(() => {
      const value = this.backups.value();
      if (!value || this.loaded) return;
      this.loaded = true;
      this.form.reset({ frequency: value.settings.frequency, hour: value.job?.dailyHour ?? 3, retention: value.settings.retention });
    });
    pollWhileVisible(() => {
      if (this.busy()) this.backups.reload();
    }, 3000);
  }

  // Les lignes de p-table ne sont pas typées : libellés par méthode.
  protected sizeOf(backup: BackupDto): string {
    return formatBytes(backupSize(backup));
  }

  protected filesOf(backup: BackupDto): string {
    return backupFilesText(backup);
  }

  protected when(backup: BackupDto): string {
    return formatDate(backup.createdAt, DATE_TIME_FORMAT, this.locale);
  }

  /** Menu « Télécharger » : un élément par fichier présent (lien direct, le serveur envoie le fichier). */
  protected openDownloads(event: Event, backup: BackupDto, menu: Menu): void {
    this.open(event, `t-${backup.id}`, this.downloadItems(backup, $localize`SQL (restaurable)`, $localize`JSONL (lisible)`), menu);
  }

  /** Menu ⋮ : restaurer (s'il y a un fichier SQL), supprimer. */
  protected openActions(event: Event, backup: BackupDto, menu: Menu): void {
    this.open(event, `a-${backup.id}`, this.actionItems(backup), menu);
  }

  /** Menu ⋮ de la liste : téléchargements et actions réunis. */
  protected openAll(event: Event, backup: BackupDto, menu: Menu): void {
    const downloads = this.downloadItems(backup, $localize`Télécharger en SQL`, $localize`Télécharger en JSONL`);
    this.open(event, `p-${backup.id}`, [...downloads, { separator: true }, ...this.actionItems(backup)], menu);
  }

  protected menuShown(): void {
    this.openKey.set(this.pendingKey);
  }

  protected menuHidden(): void {
    this.openKey.set(null);
  }

  protected async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const { frequency, hour, retention } = this.form.getRawValue();
    this.error.set(null);
    this.saving.set(true);
    try {
      await this.api.saveBackupSettings({ frequency, retention: retention ?? 5 });
      if (hour !== this.job()?.dailyHour) await this.api.updateJob('backup', { dailyHour: hour });
      this.form.markAsPristine();
      this.messages.add({ severity: 'success', summary: $localize`Sauvegardes`, detail: $localize`Réglages enregistrés.`, life: 3000 });
      this.backups.reload();
    } catch (error) {
      this.error.set(apiErrorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  protected async runNow(): Promise<void> {
    this.error.set(null);
    this.starting.set(true);
    try {
      await this.api.runBackup();
      this.messages.add({ severity: 'info', summary: $localize`Sauvegardes`, detail: $localize`Sauvegarde lancée.`, life: 3000 });
    } catch (error) {
      this.error.set(apiErrorCode(error) === 'CONFLICT' ? $localize`Une sauvegarde est déjà en cours ou en attente.` : apiErrorMessage(error));
    } finally {
      this.starting.set(false);
      this.backups.reload();
    }
  }

  /** Restauration en échec : la liste (et le message d'erreur) sont relus. */
  protected restoreFinished(): void {
    this.backups.reload();
  }

  private downloadItems(backup: BackupDto, sqlLabel: string, jsonlLabel: string): MenuItem[] {
    const items: MenuItem[] = [];
    if (backup.sql) items.push({ label: `${sqlLabel} · ${formatBytes(backup.sql.sizeBytes)}`, icon: 'ti ti-file-type-sql', url: this.api.backupDownloadUrl(backup.id, 'sql') });
    if (backup.jsonl) items.push({ label: `${jsonlLabel} · ${formatBytes(backup.jsonl.sizeBytes)}`, icon: 'ti ti-file-text', url: this.api.backupDownloadUrl(backup.id, 'jsonl') });
    return items;
  }

  private actionItems(backup: BackupDto): MenuItem[] {
    return [
      {
        label: $localize`Restaurer…`,
        icon: 'ti ti-restore',
        disabled: !backup.sql,
        ...(backup.sql ? {} : { title: $localize`Pas de fichier SQL : cette sauvegarde ne peut pas être restaurée.` }),
        command: () => this.restoring.set(backup),
      },
      { separator: true },
      { label: $localize`Supprimer`, icon: 'ti ti-trash', command: () => void this.remove(backup) },
    ];
  }

  private open(event: Event, key: string, items: MenuItem[], menu: Menu): void {
    this.menuItems.set(items);
    this.pendingKey = key;
    menu.toggle(event);
  }

  /** Supprime les deux fichiers d'une sauvegarde, après confirmation. */
  private async remove(backup: BackupDto): Promise<void> {
    const message = $localize`Les fichiers SQL et JSONL de la sauvegarde du ${this.when(backup)}:date: seront effacés du serveur. Cette action est définitive.`;
    if (!(await confirmDanger(this.confirmation, $localize`Supprimer cette sauvegarde ?`, message))) return;
    this.error.set(null);
    this.removing.set(backup.id);
    try {
      await this.api.deleteBackup(backup.id);
      this.messages.add({ severity: 'success', summary: $localize`Sauvegardes`, detail: $localize`Sauvegarde supprimée.`, life: 3000 });
    } catch (error) {
      this.error.set(apiErrorMessage(error));
    } finally {
      this.removing.set(null);
      this.backups.reload();
    }
  }
}
