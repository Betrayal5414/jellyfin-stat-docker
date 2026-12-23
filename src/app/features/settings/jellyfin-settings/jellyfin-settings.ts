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
import {apiErrorMessage, apiUrl, handledByCaller} from '../../../core/api/api';
import type {ConnectionCheck} from '../../../interfaces/connection-check';
import {SettingsApi} from '../settings-api';
import {STATE_ICONS} from '../state-icons';
import {FloatLabel} from "@openng/optimus-ui/floatlabel";

export const REALTIME_MODE_LABELS: Record<LiveStatusResponse['realtime']['mode'], string> = {
    idle: 'Inactif',
    websocket: 'Abonnement en direct (WebSocket)',
    polling: 'Interrogation régulière',
};

const URL_PATTERN = /^https?:\/\/\S+$/i;

/** État de chaque ligne du bilan, lu à voix haute. */
const STATE_LABELS: Record<ConnectionCheck['state'], string> = {
    ok: 'vérifié',
    warn: 'à vérifier',
    error: 'en échec',
    waiting: 'vérification en cours',
    unknown: 'non vérifié',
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
    return `${two(date.getDate())}/${two(date.getMonth() + 1)} à ${clock(iso)}`;
};
const plural = (count: number, word: string) => `${count.toLocaleString('fr-FR')} ${word}${count > 1 ? 's' : ''}`;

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
    const server = 'Serveur joignable';
    if (!settings.url) {
        checks.push({label: server, detail: 'Aucune adresse enregistrée : saisissez-la à côté.', value: null, state: 'error'});
    } else if (health === null) {
        checks.push({label: server, detail: 'Vérification…', value: null, state: 'waiting'});
    } else if (health.ok) {
        checks.push({label: `${server} - Jellyfin ${health.server.version}`, detail: `Jellyfin ${health.server.version} · « ${health.server.name} »`, value: `${health.latencyMs} ms`, state: 'ok'});
    } else if (keyFailure) {
        checks.push({label: server, detail: 'Le serveur répond.', value: null, state: 'ok'});
    } else {
        checks.push({label: server, detail: failure!.message, value: null, state: 'error'});
    }

    // Clé API : vérifiée seulement si le serveur répond.
    const key = 'Clé API valide';
    if (!settings.hasApiKey) {
        checks.push({label: key, detail: 'Aucune clé enregistrée : saisissez-la à côté.', value: null, state: 'error'});
    } else if (health === null) {
        checks.push({label: key, detail: 'Vérification…', value: 'Enregistrée', state: 'waiting'});
    } else if (health.ok) {
        const visible = health.userCount > 1 ? 'visibles' : 'visible';
        checks.push({label: key, detail: `${plural(health.userCount, 'utilisateur')} ${visible}`, value: 'Enregistrée', state: 'ok'});
    } else if (keyFailure) {
        checks.push({label: key, detail: failure!.message, value: 'Enregistrée', state: 'error'});
    } else {
        checks.push({label: key, detail: 'Non vérifiée : le serveur ne répond pas.', value: 'Enregistrée', state: 'unknown'});
    }

    if (live) {
        // Suivi en direct.
        const realtime = live.realtime;
        if (realtime.connected) {
            checks.push({
                label: 'Suivi en direct',
                detail: `${REALTIME_MODE_LABELS[realtime.mode]} · ${plural(realtime.activePlaybacks, 'lecture')} en cours`,
                value: realtime.lastSnapshotAt ? clock(realtime.lastSnapshotAt) : null,
                state: 'ok',
            });
        } else {
            checks.push({
                label: 'Suivi en direct',
                detail: realtime.lastError ?? realtime.detail ?? 'Non connecté.',
                value: null,
                state: realtime.mode === 'idle' ? 'error' : 'warn',
            });
        }

        // Lectures enregistrées : écritures en échec ou dernière erreur.
        const events = live.events;
        const written = 'Lectures enregistrées';
        if (events.failedWrites > 0 || events.lastError) {
            checks.push({
                label: written,
                detail: events.lastError?.message ?? `${plural(events.failedWrites, 'écriture')} en échec`,
                value: events.lastError ? dayClock(events.lastError.at) : null,
                state: 'warn',
            });
        } else if (events.lastInsertedAt) {
            checks.push({label: written, detail: 'Dernier événement écrit en base', value: dayClock(events.lastInsertedAt), state: 'ok'});
        } else {
            checks.push({label: written, detail: 'Aucun événement depuis le démarrage du serveur', value: null, state: 'unknown'});
        }
    }

    // Rattrapage par le journal d'activité de Jellyfin.
    if (reconcile) {
        const label = 'Rattrapage par le journal d’activité';
        if (!reconcile.enabled) {
            checks.push({label, detail: 'Suspendu (onglet Synchronisation) : les lectures manquées ne sont plus récupérées.', value: null, state: 'warn'});
        } else if (reconcile.lastStatus === 'failed' || reconcile.lastStatus === 'interrupted') {
            checks.push({
                label,
                detail: 'Dernière exécution en échec : détail dans l’onglet Synchronisation.',
                value: reconcile.lastRunAt ? dayClock(reconcile.lastRunAt) : null,
                state: 'error',
            });
        } else if (reconcile.lastRunAt) {
            checks.push({label, detail: 'Lectures manquées récupérées dans Jellyfin', value: dayClock(reconcile.lastRunAt), state: 'ok'});
        } else {
            checks.push({label, detail: 'Pas encore exécuté', value: null, state: 'unknown'});
        }
    }
    return checks;
}

/** Étiquette de l'en-tête du bilan : le pire état rencontré. */
export function checksSummary(checks: readonly ConnectionCheck[]): {value: string; severity: 'success' | 'warn' | 'danger' | 'info'} {
    const count = (state: ConnectionCheck['state']) => checks.filter((check) => check.state === state).length;
    const errors = count('error');
    const warnings = count('warn');
    if (errors > 0) return {value: errors > 1 ? `${errors} problèmes` : '1 problème', severity: 'danger'};
    if (warnings > 0) return {value: warnings > 1 ? `${warnings} points à vérifier` : '1 point à vérifier', severity: 'warn'};
    if (count('waiting') > 0) return {value: 'Vérification…', severity: 'info'};
    return {value: 'Tout fonctionne', severity: 'success'};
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
            this.messages.add({severity: 'success', summary: 'Connexion enregistrée', detail: 'Le suivi en direct redémarre avec la nouvelle connexion.', life: 4000});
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
