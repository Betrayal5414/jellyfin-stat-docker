import { HttpClient, HttpContext } from '@angular/common/http';
import { Service, effect, inject, signal, untracked } from '@angular/core';
import type {
  DeleteHistorySessionsRequest,
  DeleteHistorySessionsResponse,
  HideHistorySessionsRequest,
  HideHistorySessionsResponse,
  PlaybackSessionDto,
} from '@contracts';
import { ConfirmationService, MessageService, type MenuItem } from '@openng/optimus-ui/api';
import { firstValueFrom } from 'rxjs';
import { SILENT_ERRORS, apiErrorMessage, apiUrl } from '../api/api';
import { confirmDanger } from '../confirm/confirm-danger';
import { activeLocale } from '../i18n/active-language';
import { pluralForm } from '../i18n/plural';

/** Lecture encore suivie en direct : elle ne peut pas être supprimée. */
export const isInProgress = (session: Pick<PlaybackSessionDto, 'state'>) => session.state === 'active' || session.state === 'paused';

const count = (value: number) => value.toLocaleString(activeLocale());
const SUMMARY = $localize`Historique`;

/**
 * Masquage et suppression définitive de lectures, depuis l'historique, le détail d'une lecture ou
 * les « Dernières lectures » :
 * - masquer est réversible : pas de confirmation ;
 * - supprimer demande confirmation (session, événements bruts et liens statistiques effacés) ;
 * - après une modification, `changes` change : les pages abonnées (`reloadOnSessionChanges`)
 *   rechargent leurs chiffres.
 * Les erreurs sont affichées en notification ; chaque méthode renvoie vrai si l'action a abouti.
 */
@Service()
export class SessionActions {
  private readonly http = inject(HttpClient);
  private readonly confirmation = inject(ConfirmationService);
  private readonly messages = inject(MessageService);
  private readonly silent = { context: new HttpContext().set(SILENT_ERRORS, true) };
  private readonly version = signal(0);
  /** Change après chaque masquage ou suppression réussi. */
  readonly changes = this.version.asReadonly();

  /** Masque des lectures (hors statistiques) ou les rend visibles. */
  async setHidden(ids: readonly number[], hidden: boolean): Promise<boolean> {
    if (ids.length === 0) return false;
    const body: HideHistorySessionsRequest = { ids: [...ids], hidden };
    try {
      await firstValueFrom(this.http.post<HideHistorySessionsResponse>(apiUrl('history/hide'), body, this.silent));
    } catch (error) {
      this.messages.add({ severity: 'error', summary: SUMMARY, detail: apiErrorMessage(error), life: 6000 });
      return false;
    }
    const n = count(ids.length);
    const detail = hidden
      ? pluralForm(ids.length, { one: $localize`Lecture masquée : hors statistiques.`, other: $localize`${n}:count: lectures masquées : hors statistiques.` })
      : pluralForm(ids.length, { one: $localize`Lecture rendue visible.`, other: $localize`${n}:count: lectures rendues visibles.` });
    this.messages.add({ severity: 'success', summary: SUMMARY, detail, life: 3000 });
    this.version.update((value) => value + 1);
    return true;
  }

  /**
   * Supprime définitivement des lectures, après confirmation. Les lectures en cours sont laissées
   * par le serveur (et signalées). `subject` complète la question (« de Film un »…).
   */
  async remove(sessions: readonly Pick<PlaybackSessionDto, 'id' | 'state'>[], subject = ''): Promise<boolean> {
    const ids = sessions.filter((session) => !isInProgress(session)).map((session) => session.id);
    if (ids.length === 0) {
      this.messages.add({ severity: 'warn', summary: SUMMARY, detail: $localize`Une lecture en cours ne peut pas être supprimée.`, life: 5000 });
      return false;
    }
    if (!(await this.confirm(ids.length, subject))) return false;
    const body: DeleteHistorySessionsRequest = { ids };
    let result: DeleteHistorySessionsResponse;
    try {
      result = await firstValueFrom(this.http.post<DeleteHistorySessionsResponse>(apiUrl('history/delete'), body, this.silent));
    } catch (error) {
      this.messages.add({ severity: 'error', summary: SUMMARY, detail: apiErrorMessage(error), life: 6000 });
      return false;
    }
    const skipped = sessions.length - result.deleted;
    const deleted = count(result.deleted);
    const left = count(skipped);
    const detail = [
      result.deleted > 0
        ? pluralForm(result.deleted, { one: $localize`Lecture supprimée.`, other: $localize`${deleted}:count: lectures supprimées.` })
        : $localize`Aucune lecture supprimée.`,
      skipped > 0 ? pluralForm(skipped, { one: $localize`En cours ou introuvable : ${left}:count:.`, other: $localize`En cours ou introuvables : ${left}:count:.` }) : '',
    ]
      .filter(Boolean)
      .join(' ');
    this.messages.add({ severity: result.deleted > 0 ? 'success' : 'warn', summary: SUMMARY, detail, life: 4000 });
    if (result.deleted > 0) this.version.update((value) => value + 1);
    return result.deleted > 0;
  }

  /**
   * Menu d'actions sur un groupe de lectures (un visionnage ou une lecture) : masquer ou rendre
   * visible (selon que toutes sont déjà masquées), supprimer définitivement (sauf lectures en cours).
   */
  menuItems(sessions: readonly Pick<PlaybackSessionDto, 'id' | 'state' | 'hiddenAt'>[], subject = ''): MenuItem[] {
    const ids = sessions.map((session) => session.id);
    const allHidden = sessions.length > 0 && sessions.every((session) => session.hiddenAt !== null);
    return [
      {
        label: allHidden ? $localize`Rendre visible` : $localize`Masquer`,
        icon: allHidden ? 'ti ti-eye' : 'ti ti-eye-off',
        command: () => void this.setHidden(ids, !allHidden),
      },
      {
        label: $localize`Supprimer définitivement`,
        icon: 'ti ti-trash',
        disabled: sessions.every(isInProgress),
        command: () => void this.remove(sessions, subject),
      },
    ];
  }

  private confirm(total: number, subject: string): Promise<boolean> {
    const of = subject ? ` ${subject}` : '';
    const n = count(total);
    return confirmDanger(
      this.confirmation,
      pluralForm(total, { one: $localize`Supprimer cette lecture ?`, other: $localize`Supprimer ${n}:count: lectures ?` }),
      pluralForm(total, {
        one: $localize`La lecture${of}:subject: sera effacée de la base avec ses événements bruts. Cette action est définitive : pour seulement l’écarter des statistiques, masquez-la.`,
        other: $localize`Les ${n}:count: lectures${of}:subject: seront effacées de la base avec leurs événements bruts. Cette action est définitive : pour seulement les écarter des statistiques, masquez-les.`,
      }),
    );
  }
}

/**
 * Recharge les ressources données après chaque masquage ou suppression (pas au premier passage).
 * À appeler dans un contexte d'injection (constructeur d'un composant).
 */
export function reloadOnSessionChanges(resources: () => readonly { reload(): unknown }[]): void {
  const actions = inject(SessionActions);
  let initial = true;
  effect(() => {
    actions.changes();
    if (initial) {
      initial = false;
      return;
    }
    untracked(() => resources().forEach((resource) => resource.reload()));
  });
}
