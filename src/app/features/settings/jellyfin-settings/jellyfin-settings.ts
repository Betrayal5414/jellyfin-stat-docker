import {DatePipe} from '@angular/common';
import {httpResource} from '@angular/common/http';
import {Component, computed, effect, inject, linkedSignal, signal} from '@angular/core';
import {FormField, FormRoot, form, minLength, pattern, required} from '@angular/forms/signals';
import type {JellyfinSettingsResponse, JellyfinTestErrorCode, JellyfinTestResponse, LiveStatusResponse, SyncJobDto, SyncStatusResponse} from '@contracts';
import {MessageService} from '@openng/optimus-ui/api';
import {Button} from '@openng/optimus-ui/button';
import {Card} from '@openng/optimus-ui/card';
import {InputText} from '@openng/optimus-ui/inputtext';
import {Message} from '@openng/optimus-ui/message';
import {Skeleton} from '@openng/optimus-ui/skeleton';
import {Tag} from '@openng/optimus-ui/tag';
import {apiErrorMessage, apiUrl, connectionWarnings, handledByCaller, realtimeDetail, translatedMessage} from '../../../core/api/api';
import type {ConnectionCheck} from '../../../interfaces/connection-check';
import {SettingsApi} from '../settings-api';
import {STATE_ICONS} from '../state-icons';
import {FloatLabel} from "@openng/optimus-ui/floatlabel";
import { activeLocale } from '../../../core/i18n/active-language';
import { countLabel } from '../../../core/i18n/plural';

export const REALTIME_MODE_LABELS: Record<LiveStatusResponse['realtime']['mode'], string> = {
    idle: $localize`Inactif`,
    websocket: $localize`Abonnement en direct (WebSocket)`,
    polling: $localize`Interrogation régulière`,
};

const URL_PATTERN = /^https?:\/\/\S+$/i;

/** État de chaque ligne du bilan, lu à voix haute. */
const STATE_LABELS: Record<ConnectionCheck['state'], string> = {
    ok: $localize`vérifié`,
    warn: $localize`à vérifier`,
    error: $localize`en échec`,
    waiting: $localize`vérification en cours`,
    unknown: $localize`non vérifié`,
};

/** Échecs du test qui viennent de la clé : le serveur, lui, a répondu. */
const KEY_ERRORS: readonly JellyfinTestErrorCode[] = ['JELLYFIN_INVALID_API_KEY', 'JELLYFIN_API_KEY_MISSING', 'JELLYFIN_API_KEY_UNREADABLE'];

const two = (n: number) => String(n).padStart(2, '0');
/** « 18:11 » dans le fuseau du navigateur. */
const clock = (iso: string) => {
    const date = new Date(iso);
    return `${two(date.getHours())}:${two(date.getMinutes())}`;
};
/** « 30/11 à 18:11 » dans le fuseau du navigateur. */
const dayClock = (iso: string) => {
    const date = new Date(iso);
    const day = `${two(date.getDate())}/${two(date.getMonth() + 1)}`;
    return $localize`${day}:day: à ${clock(iso)}:time:`;
};

/** Ce que le bilan de la connexion lit : réglages, test de la connexion enregistrée, direct, rattrapage. */
export interface ConnectionFacts {
    settings: JellyfinSettingsResponse;
    /** `null` : test en cours. */
    health: JellyfinTestResponse | null;
    live: LiveStatusResponse | null;
    /** Tâche « Rattrapage par le journal d'activité » ; `null` si l'état des tâches n'est pas lu. */
    reconcile: SyncJobDto | null;
}

/**
 * Bilan de la connexion, une ligne par vérification : serveur joignable, clé API valide, suivi en
 * direct, lectures enregistrées, rattrapage par le journal d'activité.
 */
export function connectionChecks({settings, health, live, reconcile}: ConnectionFacts): ConnectionCheck[] {
    const checks: ConnectionCheck[] = [];
    const failure = health && !health.ok ? health.error : null;
    const keyFailure = failure !== null && KEY_ERRORS.includes(failure.code);

    // Serveur : une erreur de clé prouve qu'il répond.
    const server = $localize`Serveur joignable`;
    if (!settings.url) {
        checks.push({label: server, detail: $localize`Aucune adresse enregistrée : saisissez-la à côté.`, value: null, state: 'error'});
    } else if (health === null) {
        checks.push({label: server, detail: $localize`Vérification…`, value: null, state: 'waiting'});
    } else if (health.ok) {
        checks.push({label: `${server} - Jellyfin ${health.server.version}`, detail: `Jellyfin ${health.server.version} · « ${health.server.name} »`, value: `${health.latencyMs} ms`, state: 'ok'});
    } else if (keyFailure) {
        checks.push({label: server, detail: $localize`Le serveur répond.`, value: null, state: 'ok'});
    } else {
        checks.push({label: server, detail: translatedMessage(failure!), value: null, state: 'error'});
    }

    // Clé API : vérifiée seulement si le serveur répond.
    const key = $localize`Clé API valide`;
    if (!settings.hasApiKey) {
        checks.push({label: key, detail: $localize`Aucune clé enregistrée : saisissez-la à côté.`, value: null, state: 'error'});
    } else if (health === null) {
        checks.push({label: key, detail: $localize`Vérification…`, value: $localize`Enregistrée`, state: 'waiting'});
    } else if (health.ok) {
        const users = countLabel(health.userCount, { one: $localize`utilisateur visible`, other: $localize`utilisateurs visibles` });
        checks.push({label: key, detail: users, value: $localize`Enregistrée`, state: 'ok'});
    } else if (keyFailure) {
        checks.push({label: key, detail: translatedMessage(failure!), value: $localize`Enregistrée`, state: 'error'});
    } else {
        checks.push({label: key, detail: $localize`Non vérifiée : le serveur ne répond pas.`, value: $localize`Enregistrée`, state: 'unknown'});
    }

    if (live) {
        // Suivi en direct.
        const realtime = live.realtime;
        if (realtime.connected) {
            checks.push({
                label: $localize`Suivi en direct`,
                detail: `${REALTIME_MODE_LABELS[realtime.mode]} · ${countLabel(realtime.activePlaybacks, { one: $localize`lecture en cours`, other: $localize`lectures en cours` })}`,
                value: realtime.lastSnapshotAt ? clock(realtime.lastSnapshotAt) : null,
                state: 'ok',
            });
        } else {
            checks.push({
                label: $localize`Suivi en direct`,
                detail:
                    (realtime.lastError === null ? null : translatedMessage({key: realtime.lastErrorKey, params: realtime.lastErrorParams, message: realtime.lastError})) ??
                    realtimeDetail(realtime) ??
                    $localize`Non connecté.`,
                value: null,
                state: realtime.mode === 'idle' ? 'error' : 'warn',
            });
        }

        // Lectures enregistrées : écritures en échec ou dernière erreur.
        const events = live.events;
        const written = $localize`Lectures enregistrées`;
        if (events.failedWrites > 0 || events.lastError) {
            checks.push({
                label: written,
                detail: events.lastError?.message ?? countLabel(events.failedWrites, { one: $localize`écriture en échec`, other: $localize`écritures en échec` }),
                value: events.lastError ? dayClock(events.lastError.at) : null,
                state: 'warn',
            });
        } else if (events.lastInsertedAt) {
            checks.push({label: written, detail: $localize`Dernier événement écrit en base`, value: dayClock(events.lastInsertedAt), state: 'ok'});
        } else {
            checks.push({label: written, detail: $localize`Aucun événement depuis le démarrage du serveur`, value: null, state: 'unknown'});
        }
    }

    // Rattrapage par le journal d'activité de Jellyfin.
    if (reconcile) {
        const label = $localize`Rattrapage par le journal d’activité`;
        if (!reconcile.enabled) {
            checks.push({label, detail: $localize`Suspendu (onglet Synchronisation) : les lectures manquées ne sont plus récupérées.`, value: null, state: 'warn'});
        } else if (reconcile.lastStatus === 'failed' || reconcile.lastStatus === 'interrupted') {
            checks.push({
                label,
                detail: $localize`Dernière exécution en échec : détail dans l’onglet Synchronisation.`,
                value: reconcile.lastRunAt ? dayClock(reconcile.lastRunAt) : null,
                state: 'error',
            });
        } else if (reconcile.lastRunAt) {
            checks.push({label, detail: $localize`Lectures manquées récupérées dans Jellyfin`, value: dayClock(reconcile.lastRunAt), state: 'ok'});
        } else {
            checks.push({label, detail: $localize`Pas encore exécuté`, value: null, state: 'unknown'});
        }
    }
    return checks;
}

/** Étiquette de l'en-tête du bilan : le pire état rencontré. */
export function checksSummary(checks: readonly ConnectionCheck[]): {value: string; severity: 'success' | 'warn' | 'danger' | 'info'} {
    const count = (state: ConnectionCheck['state']) => checks.filter((check) => check.state === state).length;
    const errors = count('error');
    const warnings = count('warn');
    if (errors > 0) return {value: countLabel(errors, { one: $localize`problème`, other: $localize`problèmes` }), severity: 'danger'};
    if (warnings > 0) return {value: countLabel(warnings, { one: $localize`point à vérifier`, other: $localize`points à vérifier` }), severity: 'warn'};
    if (count('waiting') > 0) return {value: $localize`Vérification…`, severity: 'info'};
    return {value: $localize`Tout fonctionne`, severity: 'success'};
}

/**
 * Onglet « Jellyfin » : à gauche, le bilan de la connexion (la connexion enregistrée est testée à
 * l'ouverture de l'onglet) ; à droite, le formulaire pour la modifier.
 * La clé API n'est jamais renvoyée par le serveur : laissée vide, la clé enregistrée est conservée.
 * « Tester » vérifie les valeurs saisies sans les enregistrer.
 */
@Component({
    selector: 'app-jellyfin-settings',
    imports: [DatePipe, FormRoot, FormField, Button, Card, InputText, Message, Skeleton, Tag, FloatLabel],
    templateUrl: './jellyfin-settings.html',
    styleUrl: './jellyfin-settings.css',
})
export class JellyfinSettings {
  protected readonly usersLabel = (count: number) => countLabel(count, { one: $localize`utilisateur`, other: $localize`utilisateurs` });
  protected readonly text = {
    keyRequired: $localize`Obligatoire : aucune clé n’est encore enregistrée.`,
    keyKept: $localize`Laissez vide pour conserver la clé enregistrée.`,
    websocket: $localize`Suivi en direct par WebSocket disponible.`,
    polling: $localize`Suivi en direct par interrogation régulière.`,
  };

    private readonly api = inject(SettingsApi);
    private readonly messages = inject(MessageService);

    protected readonly settings = httpResource<JellyfinSettingsResponse>(() => apiUrl('settings/jellyfin'));
    protected readonly status = httpResource<LiveStatusResponse>(() => apiUrl('live/status'));
    /** Test de la connexion enregistrée (corps vide), relancé par « Vérifier à nouveau » et après un enregistrement. */
    protected readonly health = httpResource<JellyfinTestResponse>(() => ({
        url: apiUrl('settings/jellyfin/test'),
        method: 'POST',
        body: {},
        context: handledByCaller(),
    }));
    /** Tâches, pour la dernière exécution du rattrapage par le journal d'activité. */
    private readonly jobs = httpResource<SyncStatusResponse>(() => apiUrl('sync/status'));
    /** Heure de la dernière vérification. */
    protected readonly checkedAt = signal<Date | null>(null);

    protected readonly stateIcons = STATE_ICONS;
    protected readonly translatedMessage = translatedMessage;
    protected readonly connectionWarnings = connectionWarnings;
    protected readonly stateLabels = STATE_LABELS;

    /** Valeurs saisies ; l'adresse reprend celle enregistrée à chaque chargement. */
    private readonly model = linkedSignal(() => ({url: this.settings.value()?.url ?? '', apiKey: ''}));
    protected readonly connectionForm = form(
        this.model,
        (path) => {
            required(path.url, {when: ({state}) => state.touched()});
            pattern(path.url, URL_PATTERN);
            minLength(path.apiKey, 16);
        },
        {submission: {action: () => this.save()}},
    );

    protected readonly saving = signal(false);
    protected readonly testing = signal(false);
    protected readonly saveError = signal<string | null>(null);
    protected readonly testResult = signal<JellyfinTestResponse | null>(null);
    protected readonly testError = signal<string | null>(null);

    protected readonly needsApiKey = computed(() => this.settings.value()?.hasApiKey !== true);

    /** Lignes du bilan ; vide tant que les réglages ne sont pas lus. */
    protected readonly checks = computed(() => {
        const settings = this.settings.value();
        if (!settings) return [];
        // Une erreur réseau du test (rare : il répond toujours 200) compte comme un serveur injoignable.
        const error = this.health.error();
        const health: JellyfinTestResponse | null = error
            ? {ok: false, error: {code: 'JELLYFIN_UNAVAILABLE', message: apiErrorMessage(error)}}
            : this.health.isLoading() ? null : (this.health.value() ?? null);
        return connectionChecks({
            settings,
            health,
            live: this.status.value() ?? null,
            reconcile: this.jobs.value()?.jobs.find((job) => job.name === 'activity_reconcile') ?? null,
        });
    });
    protected readonly summary = computed(() => checksSummary(this.checks()));

    constructor() {
        // Heure de la vérification : à chaque fin du test de la connexion enregistrée.
        effect(() => {
            if (this.health.hasValue() || this.health.error()) this.checkedAt.set(new Date());
        });
    }

    /** Relance toutes les vérifications. */
    protected recheck(): void {
        this.settings.reload();
        this.status.reload();
        this.jobs.reload();
        this.health.reload();
    }

    protected showError(field: 'url' | 'apiKey'): boolean {
        const state = this.connectionForm[field]();
        return state.touched() && state.invalid();
    }

    protected async test(): Promise<void> {
        this.connectionForm.url().markAsTouched();
        if (this.connectionForm.url().invalid() || this.connectionForm.apiKey().invalid()) return;
        this.testing.set(true);
        this.testResult.set(null);
        this.testError.set(null);
        try {
            const {url, apiKey} = this.model();
            this.testResult.set(await this.api.testJellyfin({url: url.trim(), ...(apiKey.trim() ? {apiKey: apiKey.trim()} : {})}));
        } catch (error) {
            this.testError.set(apiErrorMessage(error));
        } finally {
            this.testing.set(false);
        }
    }

    private async save(): Promise<void> {
        this.saveError.set(null);
        this.saving.set(true);
        try {
            const {url, apiKey} = this.model();
            await this.api.saveJellyfin({url: url.trim(), ...(apiKey.trim() ? {apiKey: apiKey.trim()} : {})});
            this.messages.add({severity: 'success', summary: $localize`Connexion enregistrée`, detail: $localize`Le suivi en direct redémarre avec la nouvelle connexion.`, life: 4000});
            this.settings.reload();
            this.health.reload();
            // Laisse au suivi le temps de se reconnecter avant de relire son état.
            setTimeout(() => this.status.reload(), 1500);
        } catch (error) {
            this.saveError.set(apiErrorMessage(error));
        } finally {
            this.saving.set(false);
        }
    }
}
