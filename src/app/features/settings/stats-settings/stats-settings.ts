import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import type { StatsSettingsResponse, UpdateStatsSettingsRequest } from '@contracts';
import { MessageService } from '@openng/optimus-ui/api';
import { Card } from '@openng/optimus-ui/card';
import { InputNumber } from '@openng/optimus-ui/inputnumber';
import { Message } from '@openng/optimus-ui/message';
import { Select } from '@openng/optimus-ui/select';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { apiErrorMessage, apiUrl } from '../../../core/api/api';
import { pollWhileVisible } from '../../../core/polling/poll-while-visible';
import type { SaveState } from '../../../interfaces/save-state';
import { SaveCard } from '../save-card/save-card';
import { SettingsApi } from '../settings-api';
import { activeLocale } from '../../../core/i18n/active-language';
import { labelled } from '../../../shared/pipes/format';

/** Fuseaux horaires IANA connus du navigateur (le serveur vérifie aussi la valeur). */
export function timeZoneOptions(current: string | null): string[] {
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  const list = new Set(zones);
  if (current) list.add(current);
  return [...list].sort();
}

/** État du calcul en une phrase. */
export function computationLabel(state: StatsSettingsResponse['state']): string {
  if (state.rebuildRunning) return $localize`Reconstruction en cours…`;
  if (state.rebuildQueued) return $localize`Reconstruction en attente…`;
  if (state.outdatedCount > 0) {
    const count = state.outdatedCount.toLocaleString(activeLocale());
    return $localize`${count}:count: visionnages restent à recalculer avec les nouveaux paramètres.`;
  }
  return $localize`Statistiques à jour.`;
}

type StatsField = keyof StatsSettingsResponse['settings'] & keyof UpdateStatsSettingsRequest;

/** Réglages présentés dans le détail des modifications : libellé court et unité. */
const FIELD_LABELS: { key: StatsField; label: string; unit?: string }[] = [
  { key: 'minPlaySeconds', label: $localize`Durée minimale`, unit: 's' },
  { key: 'completionPercent', label: $localize`Seuil « terminé »`, unit: '%' },
  { key: 'completionRemainingMinutes', label: $localize`Temps restant`, unit: 'min' },
  { key: 'resumeWindowHours', label: $localize`Fenêtre de reprise`, unit: 'h' },
  { key: 'resumeMinPercent', label: $localize`Départ minimal`, unit: '%' },
  { key: 'resumeMaxDays', label: $localize`Délai maximal`, unit: $localize`:unité, jours:j` },
  { key: 'watchDate', label: $localize`Date d’un visionnage` },
  { key: 'timezone', label: $localize`Fuseau` },
];

/** Changement d'un réglage en clair : « Délai maximal : 30 j → 60 j ». */
export function fieldChange(key: StatsField, before: unknown, after: unknown): string {
  const field = FIELD_LABELS.find((item) => item.key === key)!;
  return labelled(field.label, `${fieldText(key, before, field.unit)} → ${fieldText(key, after, field.unit)}`);
}

/** Valeur d'un réglage en clair (« 300 s », « fin »). */
function fieldText(key: StatsField, value: unknown, unit?: string): string {
  if (key === 'watchDate') return value === 'end' ? $localize`fin` : $localize`début`;
  if (typeof value === 'number') return `${value.toLocaleString(activeLocale())}${unit ? ` ${unit}` : ''}`;
  return String(value ?? '—');
}

const STATUS_TITLES: Record<SaveState, string> = {
  ok: $localize`Statistiques à jour`,
  dirty: $localize`Modifications non enregistrées`,
  saving: $localize`Enregistrement…`,
  rebuild: $localize`Recalcul des statistiques en cours`,
  error: $localize`Échec de l’enregistrement`,
};

/**
 * Onglet « Statistiques » : durée minimale d'un visionnage, seuil « terminé », fenêtre de reprise et
 * fuseau horaire. Enregistrer reconstruit les statistiques à partir des sessions, qui ne sont jamais
 * modifiées. Formulaire réactif : `[formField]` de Signal Forms ne type pas les champs d'Optimus.
 */
@Component({
  selector: 'app-stats-settings',
  imports: [ReactiveFormsModule, Card, InputNumber, Message, Select, Skeleton, SaveCard],
  templateUrl: './stats-settings.html',
  styleUrl: './stats-settings.css',
})
export class StatsSettings {
  private readonly api = inject(SettingsApi);
  private readonly messages = inject(MessageService);

  protected readonly current = httpResource<StatsSettingsResponse>(() => apiUrl('settings/stats'));
  protected readonly form = new FormGroup({
    minPlaySeconds: new FormControl<number | null>(null, [Validators.required, Validators.min(0), Validators.max(3600)]),
    completionPercent: new FormControl<number | null>(null, [Validators.required, Validators.min(1), Validators.max(100)]),
    completionRemainingMinutes: new FormControl<number | null>(null, [Validators.required, Validators.min(0), Validators.max(30)]),
    resumeWindowHours: new FormControl<number | null>(null, [Validators.required, Validators.min(0), Validators.max(168)]),
    resumeMinPercent: new FormControl<number | null>(null, [Validators.required, Validators.min(1), Validators.max(50)]),
    resumeMaxDays: new FormControl<number | null>(null, [Validators.required, Validators.min(0), Validators.max(365)]),
    watchDate: new FormControl<'start' | 'end' | null>(null, [Validators.required]),
    timezone: new FormControl<string | null>(null, [Validators.required]),
  });
  protected readonly watchDates = [
    { label: $localize`Fin de la dernière lecture`, value: 'end' },
    { label: $localize`Début de la première lecture`, value: 'start' },
  ];

  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  protected readonly state = computed(() => this.current.value()?.state ?? null);
  protected readonly stateLabel = computed(() => {
    const state = this.state();
    return state ? computationLabel(state) : '';
  });
  protected readonly timeZones = computed(() => timeZoneOptions(this.current.value()?.settings.timezone ?? null));
  protected readonly busy = computed(() => {
    const state = this.state();
    return state !== null && (state.rebuildRunning || state.rebuildQueued || state.outdatedCount > 0);
  });
  protected readonly watchCountLabel = computed(() => {
    const count = this.state()?.watchCount;
    return count === undefined ? null : $localize`${count.toLocaleString(activeLocale())}:count: visionnages calculés.`;
  });
  /** Valeurs saisies, en signal (le formulaire réactif émet à chaque saisie et à chaque chargement). */
  private readonly formValue = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  /** Réglages modifiés et non enregistrés : « Durée minimale : 300 s → 240 s ». */
  protected readonly changes = computed(() => {
    const saved = this.current.value()?.settings;
    const value = this.formValue();
    if (!saved) return [];
    return FIELD_LABELS.filter(({ key }) => value[key] !== null && value[key] !== undefined && value[key] !== saved[key]).map(({ key }) =>
      fieldChange(key, saved[key], value[key]),
    );
  });

  /** État de la carte : enregistrement, erreur, modifications à enregistrer, recalcul, à jour. */
  protected readonly status = computed<SaveState>(() => {
    if (this.saving()) return 'saving';
    if (this.saveError()) return 'error';
    if (this.changes().length > 0) return 'dirty';
    return this.busy() ? 'rebuild' : 'ok';
  });
  protected readonly statusTitle = computed(() => STATUS_TITLES[this.status()]);
  protected readonly statusDetail = computed(() => {
    switch (this.status()) {
      case 'saving':
        return $localize`Envoi des nouveaux réglages.`;
      case 'error':
        return $localize`${this.saveError()}:error: Vos modifications sont gardées : réessayez.`;
      case 'dirty':
        return $localize`${this.changes().join(' · ')}:changes:. Enregistrez pour recalculer les statistiques.`;
      case 'rebuild':
        return $localize`${this.stateLabel()}:state: Les pages gardent les anciens chiffres jusqu’à la fin.`;
      default:
        return $localize`${this.watchCountLabel() ?? ''}:count: Recalcul complet chaque nuit.`.trim();
    }
  });

  /** Dernière version chargée dans le formulaire : une actualisation de l'état n'écrase pas la saisie. */
  private loadedVersion = 0;
  /** Recalcul vu en cours au dernier relevé : sa fin, vue depuis cet onglet, est annoncée par un toast. */
  private wasBusy = false;

  constructor() {
    effect(() => {
      const value = this.current.value();
      if (!value || value.settings.version === this.loadedVersion) return;
      this.loadedVersion = value.settings.version;
      const { minPlaySeconds, completionPercent, completionRemainingMinutes, resumeWindowHours, resumeMinPercent, resumeMaxDays, watchDate, timezone } = value.settings;
      this.form.reset({ minPlaySeconds, completionPercent, completionRemainingMinutes, resumeWindowHours, resumeMinPercent, resumeMaxDays, watchDate, timezone });
    });
    // Fin d'un recalcul suivi depuis cet onglet : toast de confirmation avec le nombre de visionnages.
    effect(() => {
      const state = this.state();
      if (!state) return;
      const busy = this.busy();
      if (this.wasBusy && !busy) {
        this.messages.add({
          severity: 'success',
          summary: $localize`Statistiques recalculées`,
          detail: $localize`${state.watchCount.toLocaleString(activeLocale())}:count: visionnages calculés avec les nouveaux réglages.`,
          life: 5000,
        });
      }
      this.wasBusy = busy;
    });
    pollWhileVisible(() => {
      if (this.busy()) this.current.reload();
    }, 3000);
  }

  /** Remet les valeurs enregistrées dans le formulaire. */
  protected cancel(): void {
    const value = this.current.value();
    if (!value) return;
    const { minPlaySeconds, completionPercent, completionRemainingMinutes, resumeWindowHours, resumeMinPercent, resumeMaxDays, watchDate, timezone } = value.settings;
    this.form.reset({ minPlaySeconds, completionPercent, completionRemainingMinutes, resumeWindowHours, resumeMinPercent, resumeMaxDays, watchDate, timezone });
    this.saveError.set(null);
  }

  protected invalid(name: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[name];
    return control.invalid && (control.touched || control.dirty);
  }

  protected async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const value = this.form.getRawValue();
    const body: UpdateStatsSettingsRequest = {
      minPlaySeconds: value.minPlaySeconds ?? 0,
      completionPercent: value.completionPercent ?? 90,
      completionRemainingMinutes: value.completionRemainingMinutes ?? 0,
      resumeWindowHours: value.resumeWindowHours ?? 0,
      resumeMinPercent: value.resumeMinPercent ?? 5,
      resumeMaxDays: value.resumeMaxDays ?? 0,
      watchDate: value.watchDate ?? 'end',
      timezone: value.timezone ?? 'Europe/Paris',
    };
    this.saveError.set(null);
    this.saving.set(true);
    try {
      const response = await this.api.saveStats(body);
      this.messages.add({
        severity: 'success',
        summary: $localize`Paramètres enregistrés`,
        detail: response.rebuildRequested ? $localize`Les statistiques sont en cours de reconstruction. L’historique n’est pas modifié.` : $localize`Aucun changement.`,
        life: 4000,
      });
      this.current.reload();
    } catch (error) {
      this.saveError.set(apiErrorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }
}
