import { Component, DestroyRef, OnInit, inject, input, model, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { merge } from 'rxjs';
import { DatePicker } from '@openng/optimus-ui/datepicker';
import { SelectButton } from '@openng/optimus-ui/selectbutton';
import { PHONE_BUTTONS_PT } from '../../../core/responsive/phone-buttons';
import type { PeriodPreset } from '../../../interfaces/period-preset';
import type { PeriodRange } from '../../../interfaces/period-range';
import type { StoredPeriod } from '../../../interfaces/stored-period';
import { SelectionPill } from '../selection-pill/selection-pill';

export const PERIOD_PRESETS: readonly { label: string; value: PeriodPreset }[] = [
  { label: '24 h', value: '24h' },
  { label: $localize`7 jours`, value: '7d' },
  { label: $localize`30 jours`, value: '30d' },
  { label: $localize`12 mois`, value: '12m' },
  { label: $localize`Tout`, value: 'all' },
  { label: $localize`Personnalisée`, value: 'custom' },
];

const PRESET_VALUES = new Set<string>(PERIOD_PRESETS.map((preset) => preset.value));
const pad = (value: number) => String(value).padStart(2, '0');

/** Date locale du navigateur au format `AAAA-MM-JJ` (jamais via toISOString, qui passe en UTC). */
export function toLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Période d'un raccourci, jour en cours compris (7 jours = aujourd'hui et les 6 précédents). */
export function presetRange(preset: Exclude<PeriodPreset, 'custom'>, now: Date): PeriodRange {
  const to = toLocalDate(now);
  const daysAgo = (days: number) => toLocalDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));
  switch (preset) {
    case '24h':
      return { from: null, to: null, since: new Date(now.getTime() - 24 * 3_600_000).toISOString() };
    case '7d':
      return { from: daysAgo(6), to };
    case '30d':
      return { from: daysAgo(29), to };
    case '12m':
      return { from: toLocalDate(new Date(now.getFullYear(), now.getMonth() - 11, 1)), to };
    case 'all':
      return { from: null, to: null };
  }
}

/** Période choisie dans le calendrier ; `null` tant que les deux dates ne sont pas choisies. */
export function customRange(dates: readonly (Date | null)[] | null): PeriodRange | null {
  const [start, end] = dates ?? [];
  if (!start || !end) return null;
  const [from, to] = [toLocalDate(start), toLocalDate(end)].sort();
  return { from: from ?? null, to: to ?? null };
}

/** Lit le choix mémorisé sous `key` ; `null` s'il est absent, illisible, ou si le stockage est indisponible. */
export function readStoredPeriod(key: string | undefined): StoredPeriod | null {
  if (!key) return null;
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null') as unknown;
    if (typeof value !== 'object' || value === null || !('preset' in value) || typeof value.preset !== 'string' || !PRESET_VALUES.has(value.preset)) return null;
    const stored = value as StoredPeriod;
    if (stored.preset === 'custom' && !(Array.isArray(stored.dates) && stored.dates.length === 2)) return null;
    return stored;
  } catch {
    return null;
  }
}

const parseLocalDate = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
};

/** Période initiale d'une page : le choix mémorisé, sinon `fallback`. */
export function initialPeriod(key: string | undefined, fallback: Exclude<PeriodPreset, 'custom'> = '30d', now = new Date()): PeriodRange {
  const stored = readStoredPeriod(key);
  if (stored?.preset === 'custom' && stored.dates) return customRange(stored.dates.map(parseLocalDate)) ?? presetRange(fallback, now);
  return presetRange(stored && stored.preset !== 'custom' ? stored.preset : fallback, now);
}

/**
 * Sélecteur de période : raccourcis (24 h, 7 jours, 30 jours, 12 mois, tout) ou dates choisies.
 * Utilisation : `<app-period-picker [(range)]="periode" storageKey="…" />` ; avec `storageKey`, le
 * dernier choix est mémorisé (utiliser `initialPeriod(storageKey)` pour la valeur de départ).
 * Formulaire réactif : le `[formField]` de Signal Forms ne type pas le calendrier d'Optimus.
 */
@Component({
  selector: 'app-period-picker',
  imports: [ReactiveFormsModule, SelectButton, SelectionPill, DatePicker],
  templateUrl: './period-picker.html',
  styleUrl: './period-picker.css',
})
export class PeriodPicker implements OnInit {
  /** Période choisie (lecture et écriture). Par défaut : 30 derniers jours. */
  readonly range = model<PeriodRange>(presetRange('30d', new Date()));
  /** Clé de mémorisation du choix (par page) ; sans clé, rien n'est mémorisé. */
  readonly storageKey = input<string>();
  /** Raccourci affiché sans choix mémorisé (même valeur que le `fallback` d'`initialPeriod`). */
  readonly defaultPreset = input<Exclude<PeriodPreset, 'custom'>>('30d');

  protected readonly presets = [...PERIOD_PRESETS];
  protected readonly phoneButtons = PHONE_BUTTONS_PT;
  protected readonly today = new Date();
  protected readonly preset = new FormControl<PeriodPreset>('30d', { nonNullable: true });
  protected readonly dates = new FormControl<(Date | null)[] | null>(null);
  protected readonly presetValue = signal<PeriodPreset>(this.preset.value);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    // Choix mémorisé : réappliqué sans émettre (la page a déjà la même période de départ).
    const stored = readStoredPeriod(this.storageKey());
    if (stored?.dates) this.dates.setValue(stored.dates.map(parseLocalDate), { emitEvent: false });
    const preset = stored?.preset ?? this.defaultPreset();
    this.preset.setValue(preset, { emitEvent: false });
    this.presetValue.set(preset);
    merge(this.preset.valueChanges, this.dates.valueChanges)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        const preset = this.preset.value;
        this.presetValue.set(preset);
        const range = preset === 'custom' ? customRange(this.dates.value) : presetRange(preset, new Date());
        if (!range) return;
        this.range.set(range);
        this.remember(preset, range);
      });
  }

  private remember(preset: PeriodPreset, range: PeriodRange): void {
    const key = this.storageKey();
    if (!key) return;
    const stored: StoredPeriod = preset === 'custom' && range.from && range.to ? { preset, dates: [range.from, range.to] } : { preset };
    try {
      localStorage.setItem(key, JSON.stringify(stored));
    } catch {
      // Choix non mémorisé (stockage indisponible).
    }
  }
}
