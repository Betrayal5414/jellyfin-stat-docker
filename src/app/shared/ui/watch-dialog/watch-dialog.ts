import { activeLocale } from '../../../core/i18n/active-language';
import { pluralForm } from '../../../core/i18n/plural';
import { DatePipe, formatDate } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, LOCALE_ID, computed, inject, model, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { HistoryWatchDto, PlaybackSessionDto, StatsSettingsResponse } from '@contracts';
import { ButtonDirective, ButtonIcon, ButtonLabel } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { Tag } from '@openng/optimus-ui/tag';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import { apiUrl } from '../../../core/api/api';
import { itemImageUrl } from '../../../core/api/stats-query';
import { SessionActions, isInProgress } from '../../../core/history/session-actions';
import type { KeyFigure } from '../../../interfaces/key-figure';
import type { WatchSegment } from '../../../interfaces/watch-segment';
import type { WatchedShare } from '../../../interfaces/watched-share';
import { mediaRoute } from '../../media-route';
import { DATE_SHORT_TIME_FORMAT, DATE_TIME_FORMAT, SHORT_TIME_FORMAT, TICKS_PER_MS, formatDuration, formatPosition, sessionEpisodeLabel, sessionTitle, sessionWatched } from '../../pipes/format';
import { DurationPipe } from '../../pipes/format.pipes';
import { MethodTag } from '../method-tag/method-tag';
import { Poster } from '../poster/poster';
import { UserAvatar } from '../user-avatar/user-avatar';

/** Circonférence de l'anneau de la part vue (rayon 15 dans une zone de 36 × 36). */
const GAUGE_LENGTH = 2 * Math.PI * 15;
/** « Départ minimal d'une reprise » par défaut (%), en attendant les réglages des statistiques. */
const DEFAULT_RESUME_MIN_PERCENT = 5;

/** Partie du média regardée par une lecture, en ticks ; `estimated` : placée faute de position connue. */
export interface WatchSpan {
  session: PlaybackSessionDto;
  from: number;
  to: number;
  estimated: boolean;
}

/**
 * Place chaque lecture d'un visionnage sur la durée du média, de la plus ancienne à la plus récente :
 * - positions connues : de la position de départ à la plus avancée ;
 * - positions inconnues (import Jellystat, rattrapage sans position) : à la suite de la lecture précédente
 *   (ou au début), sur la longueur du temps joué ;
 * - un départ à moins de `snap` de la fin de la lecture précédente (ou du début, pour la première) est
 *   ramené à celle-ci : le départ d'une lecture rattrapée n'est qu'une estimation (fin moins temps joué), et
 *   les statistiques traitent de même un départ sous le « départ minimal d'une reprise » comme un début.
 * Les lectures sans durée jouée ni position sont laissées de côté.
 */
export function placeSessions(sessions: readonly PlaybackSessionDto[], runtime: number, snap: number): WatchSpan[] {
  const spans: WatchSpan[] = [];
  let cursor = 0;
  for (const session of sessions) {
    const reached = Math.max(session.endPositionTicks ?? 0, session.maxPositionTicks ?? 0);
    const known = session.startPositionTicks !== null && reached > session.startPositionTicks;
    let from = known ? session.startPositionTicks! : cursor;
    let to = known ? reached : cursor + session.playDurationMs * TICKS_PER_MS;
    if (known && from > cursor && from - cursor <= snap) from = cursor;
    from = Math.min(from, runtime);
    to = Math.min(to, runtime);
    if (to <= from) continue;
    spans.push({ session, from, to, estimated: !known });
    cursor = Math.max(cursor, to);
  }
  return spans;
}

/** Réunion des parties regardées : intervalles triés, ceux qui se touchent ou se chevauchent fusionnés. */
export function mergeSpans(spans: readonly Pick<WatchSpan, 'from' | 'to'>[]): { from: number; to: number }[] {
  const merged: { from: number; to: number }[] = [];
  for (const { from, to } of [...spans].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else merged.push({ from, to });
  }
  return merged;
}

type Severity = 'success' | 'info' | 'warn' | 'secondary' | 'danger' | 'contrast';

/**
 * Détail d'un visionnage (une lecture, ou plusieurs quand il y a eu des reprises) dans une boîte
 * p-dialog, ouverte depuis les « Dernières lectures » : en-tête du média et de l'utilisateur, chiffres
 * clés (temps regardé, part vue, lectures, pause), frise des parties regardées, puis une ligne par lecture.
 * Tout vient du visionnage déjà chargé (`GET /history/watches`) ; seuls les réglages des statistiques sont
 * lus à l'ouverture, pour hachurer le générique sur la frise. Masquer ou supprimer ferme la boîte : les pages
 * se rechargent ensuite (`reloadOnSessionChanges`).
 */
@Component({
  selector: 'app-watch-dialog',
  imports: [DatePipe, RouterLink, ButtonDirective, ButtonIcon, ButtonLabel, Dialog, Tag, Tooltip, DurationPipe, MethodTag, Poster, UserAvatar],
  templateUrl: './watch-dialog.html',
  styleUrl: './watch-dialog.css',
})
export class WatchDialog {
  private readonly actions = inject(SessionActions);
  private readonly locale = inject(LOCALE_ID);
  /** Visionnage affiché ; `null` ferme la boîte. */
  readonly watch = model<HistoryWatchDto | null>(null);

  protected readonly visible = computed(() => this.watch() !== null);
  protected readonly working = signal(false);
  protected readonly gaugeLength = GAUGE_LENGTH;

  /** Réglages des statistiques (durée du générique), lus seulement quand la boîte est ouverte. */
  private readonly statsSettings = httpResource<StatsSettingsResponse>(() => (this.visible() ? apiUrl('settings/stats') : undefined));

  protected readonly first = computed(() => this.watch()?.sessions[0] ?? null);
  protected readonly last = computed(() => this.watch()?.sessions.at(-1) ?? null);
  protected readonly sessions = computed(() => this.watch()?.sessions ?? []);

  protected readonly title = computed(() => {
    const first = this.first();
    return first ? sessionTitle(first) : '';
  });
  /** « Saison 2 · Épisode 4 » pour un épisode, « Film » sinon. */
  protected readonly subtitle = computed(() => {
    const first = this.first();
    if (!first) return '';
    return first.series ? sessionEpisodeLabel(first) || $localize`Épisode` : $localize`Film`;
  });
  protected readonly imageUrl = computed(() => {
    const first = this.first();
    return first ? itemImageUrl(first.series?.id ?? first.item.id, null, 120) : null;
  });
  /** Lien du titre, comme dans l'historique : la fiche du film ou de l'épisode. */
  protected readonly titleRoute = computed(() => {
    const first = this.first();
    return first ? mediaRoute({ id: first.item.id, type: first.item.type, seriesId: first.series?.id ?? null }) : null;
  });

  /** Part vue du visionnage selon les statistiques, sinon la meilleure de ses lectures. */
  protected readonly watched = computed<WatchedShare | null>(() => {
    const watch = this.watch();
    if (!watch) return null;
    if (watch.completion !== null) return { percent: Math.min(100, Math.round(watch.completion * 100)), estimated: watch.completionEstimated };
    const shares = watch.sessions.map(sessionWatched).filter((share): share is WatchedShare => share !== null);
    return shares.length > 0 ? shares.reduce((best, share) => (share.percent > best.percent ? share : best)) : null;
  });
  protected readonly gaugeDash = computed(() => `${((this.watched()?.percent ?? 0) / 100) * GAUGE_LENGTH} ${GAUGE_LENGTH}`);
  protected readonly watchedLabel = computed(() => {
    const share = this.watched();
    if (!share) return '—';
    const percent = $localize`${share.percent}:percent: %`;
    return share.estimated ? `≈ ${percent}` : percent;
  });

  /** Les chiffres autour de la part vue : temps regardé, avant elle ; lectures et pause, après. */
  protected readonly playFigure = computed<KeyFigure>(() => ({ label: $localize`Temps regardé`, value: formatDuration(this.watch()?.playDurationMs ?? 0) }));
  protected readonly afterFigures = computed<KeyFigure[]>(() => {
    const sessions = this.sessions();
    const pause = sessions.reduce((sum, session) => sum + session.pauseDurationMs, 0);
    return [
      { label: pluralForm(sessions.length, { one: $localize`Lecture`, other: $localize`Lectures` }), value: sessions.length.toLocaleString(activeLocale()) },
      { label: $localize`En pause`, value: pause > 0 ? formatDuration(pause) : null },
    ];
  });

  /** Étiquettes de l'en-tête. */
  protected readonly tags = computed(() => {
    const watch = this.watch();
    const last = this.last();
    if (!watch || !last) return [];
    const tags: { label: string; severity: Severity }[] = [];
    if (last.state === 'active') tags.push({ label: $localize`En cours`, severity: 'success' });
    else if (last.state === 'paused') tags.push({ label: $localize`En pause`, severity: 'warn' });
    else if (watch.completed !== null) tags.push(watch.completed ? { label: $localize`Terminé`, severity: 'success' } : { label: $localize`Non terminé`, severity: 'secondary' });
    if (watch.sessions.length > 1) tags.push({ label: $localize`Reprise · ${watch.sessions.length}:count: lectures`, severity: 'info' });
    if (watch.sessions.some((session) => session.isEstimated)) tags.push({ label: $localize`Estimé`, severity: 'info' });
    if (watch.sessions.every((session) => session.hiddenAt !== null)) tags.push({ label: $localize`Masqué`, severity: 'contrast' });
    if (last.item.deleted) tags.push({ label: $localize`Supprimé`, severity: 'danger' });
    return tags;
  });

  /** Durée du média (dernière connue), en ticks. */
  private readonly runtime = computed(() => [...this.sessions()].reverse().find((session) => session.runtimeTicks)?.runtimeTicks ?? null);

  /** Parties du média regardées par chaque lecture (positions en ticks), voir `placeSessions`. */
  private readonly spans = computed(() => {
    const runtime = this.runtime();
    if (!runtime) return [];
    const percent = this.statsSettings.value()?.settings.resumeMinPercent ?? DEFAULT_RESUME_MIN_PERCENT;
    return placeSessions(this.sessions(), runtime, (runtime * percent) / 100);
  });
  /**
   * Segments de la frise, en % de la durée du média : les parties regardées, toutes lectures confondues
   * (celles qui se touchent ou se chevauchent ne font qu'un segment ; le détail par lecture est dessous).
   */
  protected readonly segments = computed<WatchSegment[]>(() => {
    const runtime = this.runtime() ?? 1;
    return mergeSpans(this.spans()).map(({ from, to }) => ({ left: (from / runtime) * 100, width: ((to - from) / runtime) * 100 }));
  });
  /** Graduations de la frise : début, quarts et fin du média. */
  protected readonly ticks = computed(() => {
    const runtime = this.runtime() ?? 0;
    return [0, 0.25, 0.5, 0.75, 1].map((share) => formatPosition(runtime * share));
  });
  /** Générique hachuré : les dernières minutes, d'après le réglage « terminé » des statistiques (0 : aucun). */
  protected readonly creditsPercent = computed(() => {
    const runtime = this.runtime();
    const minutes = this.statsSettings.value()?.settings.completionRemainingMinutes ?? 0;
    if (!runtime || minutes <= 0) return 0;
    return Math.min(100, ((minutes * 60_000 * TICKS_PER_MS) / runtime) * 100);
  });
  protected readonly friseLabel = computed(() => {
    const parts = this.spans().map(({ from, to, estimated }) => {
      const start = formatPosition(from);
      const end = formatPosition(to);
      return estimated ? $localize`environ ${start}:start: à ${end}:end:` : $localize`${start}:start: à ${end}:end:`;
    });
    const list = parts.join($localize`, puis `);
    return $localize`Parties regardées : ${list}:parts:, sur ${formatPosition(this.runtime())}:runtime:`;
  });

  protected readonly allHidden = computed(() => this.sessions().length > 0 && this.sessions().every((session) => session.hiddenAt !== null));
  protected readonly removable = computed(() => this.sessions().some((session) => !isInProgress(session)));

  /** Étiquettes d'une lecture : appareil et application, sans les valeurs inconnues (la méthode suit, cliquable : `app-method-tag`). */
  protected playbackTags(session: PlaybackSessionDto): { label: string; severity: Severity }[] {
    const tags: { label: string; severity: Severity }[] = [];
    if (session.device?.name) tags.push({ label: session.device.name, severity: 'secondary' });
    if (session.client) tags.push({ label: session.client, severity: 'secondary' });
    return tags;
  }

  protected readonly hideLabel = computed(() => (this.allHidden() ? $localize`Rendre visible` : $localize`Masquer`));
  protected readonly sessionsHeading = computed(() => pluralForm(this.sessions().length, { one: $localize`Lecture`, other: $localize`Lectures` }));

  /** « 23/11/2026, 21h05 à 22h40 », ou « …, en cours ». */
  protected sessionTimes(session: PlaybackSessionDto): string {
    const start = formatDate(session.startedAt, DATE_SHORT_TIME_FORMAT, this.locale);
    if (!session.endedAt) return $localize`${start}:start:, en cours`;
    return $localize`${start}:start: à ${formatDate(session.endedAt, SHORT_TIME_FORMAT, this.locale)}:end:`;
  }

  protected detailLabel(session: PlaybackSessionDto): string {
    return $localize`Détail de la lecture du ${formatDate(session.startedAt, DATE_TIME_FORMAT, this.locale)}:date:`;
  }

  protected async toggleHidden(): Promise<void> {
    await this.run(() => this.actions.setHidden(this.sessions().map((session) => session.id), !this.allHidden()));
  }

  protected async remove(): Promise<void> {
    const first = this.first();
    await this.run(() => this.actions.remove(this.sessions(), first ? $localize`de « ${sessionTitle(first)}:title: » (${first.user.name}:user:)` : ''));
  }

  protected close(): void {
    this.watch.set(null);
  }

  /** Action sur les lectures du visionnage ; la boîte se ferme si elle a abouti (les données ont changé). */
  private async run(action: () => Promise<boolean>): Promise<void> {
    this.working.set(true);
    try {
      if (await action()) this.close();
    } finally {
      this.working.set(false);
    }
  }
}
