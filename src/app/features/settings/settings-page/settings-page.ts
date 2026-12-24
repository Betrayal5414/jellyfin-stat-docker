import { Component, ElementRef, afterRenderEffect, inject, input, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { TabsModule } from '@openng/optimus-ui/tabs';
import type { SettingsTab } from '../../../interfaces/settings-tab';
import { AboutSettings } from '../about-settings/about-settings';
import { AccountSettings } from '../account-settings/account-settings';
import { AppearanceSettings } from '../appearance-settings/appearance-settings';
import { DataSettings } from '../data-settings/data-settings';
import { ExclusionSettings } from '../exclusion-settings/exclusion-settings';
import { JellyfinSettings } from '../jellyfin-settings/jellyfin-settings';
import { StatsSettings } from '../stats-settings/stats-settings';
import { SyncSettings } from '../sync-settings/sync-settings';

/** Correspondance entre l'adresse (`?onglet=synchronisation`) et l'onglet. */
export const SETTINGS_TAB_SLUGS: Record<SettingsTab, string> = {
  jellyfin: 'jellyfin',
  account: 'compte',
  sync: 'synchronisation',
  stats: 'statistiques',
  exclusions: 'exclusions',
  appearance: 'apparence',
  data: 'donnees',
  about: 'a-propos',
};

const TAB_BY_SLUG = new Map(Object.entries(SETTINGS_TAB_SLUGS).map(([tab, slug]) => [slug, tab as SettingsTab]));

/**
 * Page « Paramètres » : huit onglets (connexion Jellyfin, compte, synchronisation, seuils
 * statistiques, exclusions, apparence, données, à propos). L'onglet ouvert figure dans l'adresse : lien direct possible.
 * Seul l'onglet ouvert est créé et charge ses données.
 */
@Component({
  selector: 'app-settings-page',
  imports: [TabsModule, AboutSettings, AccountSettings, AppearanceSettings, DataSettings, ExclusionSettings, JellyfinSettings, StatsSettings, SyncSettings],
  templateUrl: './settings-page.html',
  styleUrl: './settings-page.css',
})
export class SettingsPage {
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Onglet demandé par l'adresse. */
  readonly onglet = input<string>();
  protected readonly tab = linkedSignal<SettingsTab>(() => TAB_BY_SLUG.get(this.onglet() ?? '') ?? 'jellyfin');
  protected readonly tabsTokens = {
    tablist: { background: 'transparent' },
    tabpanel: { background: 'transparent', padding: '1.25rem 0 0 0' },
    navButton: { background: 'var(--p-content-background)' },
  };
  protected readonly tabs: { value: SettingsTab; label: string; icon: string }[] = [
    { value: 'jellyfin', label: 'Jellyfin', icon: 'ti ti-server' },
    { value: 'account', label: $localize`Compte`, icon: 'ti ti-user-shield' },
    { value: 'sync', label: $localize`Synchronisation`, icon: 'ti ti-refresh' },
    { value: 'stats', label: $localize`Statistiques`, icon: 'ti ti-adjustments' },
    { value: 'exclusions', label: $localize`Exclusions`, icon: 'ti ti-filter-off' },
    { value: 'appearance', label: $localize`Apparence`, icon: 'ti ti-palette' },
    { value: 'data', label: $localize`Données`, icon: 'ti ti-database' },
    { value: 'about', label: $localize`À propos`, icon: 'ti ti-info-circle' },
  ];

  constructor() {
    // Barre d'onglets plus large que l'écran : l'onglet ouvert est amené dans la partie visible.
    afterRenderEffect(() => {
      const index = this.tabs.findIndex((entry) => entry.value === this.tab());
      this.host.nativeElement.querySelectorAll('[role="tab"]')[index]?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
    });
  }

  protected selectTab(value: string | number | undefined): void {
    const tab = this.tabs.find((entry) => entry.value === value)?.value;
    if (!tab) return;
    this.tab.set(tab);
    // L'adresse suit l'onglet (sans nouvelle entrée d'historique) : un rechargement le retrouve.
    void this.router.navigate([], { queryParams: { onglet: SETTINGS_TAB_SLUGS[tab] }, replaceUrl: true });
  }
}
