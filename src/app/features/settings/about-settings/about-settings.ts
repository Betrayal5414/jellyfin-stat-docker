import { DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, VERSION, computed } from '@angular/core';
import type { SystemCountsDto, SystemInfoResponse } from '@contracts';
import { Card } from '@openng/optimus-ui/card';
import { Message } from '@openng/optimus-ui/message';
import { Skeleton } from '@openng/optimus-ui/skeleton';
import { Tag } from '@openng/optimus-ui/tag';
import { apiUrl } from '../../../core/api/api';
import { APP_NAME } from '../../../layout/navigation';
import { formatBytes, formatDuration } from '../../../shared/pipes/format';
import type { AboutCountGroup } from '../../../interfaces/about-count-group';
import { UpdateSettings } from '../update-settings/update-settings';

export const ENVIRONMENT_LABELS: Record<SystemInfoResponse['environment'], string> = {
  development: 'Développement',
  demo: 'Démonstration',
  test: 'Test',
  production: 'Production',
};

export const DATA_SOURCE_LABELS: Record<SystemInfoResponse['dataSource'], string> = {
  jellyfin: 'Serveur Jellyfin',
  demo: 'Données de démonstration',
};

/** Compteurs de la base, rangés par sujet (variante B des maquettes). */
const COUNT_GROUPS: { title: string; entries: { key: keyof SystemCountsDto; label: string }[] }[] = [
  {
    title: 'Catalogue',
    entries: [
      { key: 'users', label: 'Utilisateurs' },
      { key: 'libraries', label: 'Bibliothèques' },
      { key: 'mediaItems', label: 'Médias' },
    ],
  },
  {
    title: 'Lectures',
    entries: [
      { key: 'sessions', label: 'Lectures' },
      { key: 'hiddenSessions', label: 'Masquées' },
      { key: 'watches', label: 'Visionnages calculés' },
    ],
  },
  { title: 'Stockage', entries: [{ key: 'events', label: 'Événements bruts' }] },
];

/**
 * Volume des données, prêt à afficher, en trois groupes : Catalogue, Lectures, Stockage (place
 * occupée en tête). Base injoignable : la place seule (« — »), sans compteur.
 */
export function countGroups(counts: SystemCountsDto | null, size: string): AboutCountGroup[] {
  const groups = counts
    ? COUNT_GROUPS.map(({ title, entries }) => ({
        title,
        entries: entries.map(({ key, label }) => ({ label, value: counts[key].toLocaleString('fr-FR') })),
      }))
    : [{ title: 'Stockage', entries: [] }];
  const storage = groups.find((group) => group.title === 'Stockage')!;
  storage.entries.unshift({ label: 'Place occupée', value: size });
  return groups;
}

/** Onglet « À propos » : versions, environnement, base de données, volume des données et mises à jour. */
@Component({
  selector: 'app-about-settings',
  imports: [DatePipe, Card, Message, Skeleton, Tag, UpdateSettings],
  templateUrl: './about-settings.html',
  styleUrl: './about-settings.css',
})
export class AboutSettings {
  protected readonly info = httpResource<SystemInfoResponse>(() => apiUrl('system/info'));
  protected readonly appName = APP_NAME;
  protected readonly angularVersion = VERSION.full;
  protected readonly environmentLabels = ENVIRONMENT_LABELS;
  protected readonly dataSourceLabels = DATA_SOURCE_LABELS;

  protected readonly uptime = computed(() => {
    const seconds = this.info.value()?.uptimeSeconds;
    return seconds === undefined ? '' : formatDuration(seconds * 1000);
  });
  protected readonly size = computed(() => formatBytes(this.info.value()?.database.sizeBytes ?? null));
  protected readonly groups = computed(() => countGroups(this.info.value()?.counts ?? null, this.size()));
}
