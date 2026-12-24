import { Pipe, type PipeTransform } from '@angular/core';
import { formatDuration, formatPercent, formatPosition, formatRelativeTime } from './format';

/** `{{ totalPlayMs | duration }}` → « 1 h 05 ». */
/** « 98 % » en français, « 98% » en anglais. */
@Pipe({ name: 'percentLabel' })
export class PercentLabelPipe implements PipeTransform {
  transform(value: number | string): string {
    return formatPercent(value);
  }
}

@Pipe({ name: 'duration' })
export class DurationPipe implements PipeTransform {
  transform(ms: number | null | undefined): string {
    return formatDuration(ms);
  }
}

/** Ticks Jellyfin : `{{ ticks | ticks }}` → position « 1:23:45 » ; `{{ ticks | ticks: 'duration' }}` → « 1 h 23 ». */
@Pipe({ name: 'ticks' })
export class TicksPipe implements PipeTransform {
  transform(ticks: number | null | undefined, mode: 'position' | 'duration' = 'position'): string {
    if (mode === 'duration') return formatDuration(ticks === null || ticks === undefined ? ticks : ticks / 10_000);
    return formatPosition(ticks);
  }
}

/**
 * `{{ lastWatchedAt | relativeTime }}` → « il y a 5 minutes ». Calculé à l'affichage : pour une
 * valeur qui doit s'actualiser seule (page En direct), recalculer avec un signal d'horloge.
 */
@Pipe({ name: 'relativeTime' })
export class RelativeTimePipe implements PipeTransform {
  transform(value: string | Date | null | undefined, now?: Date): string {
    return formatRelativeTime(value, now);
  }
}
