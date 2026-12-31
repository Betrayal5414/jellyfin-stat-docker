import type { NavItem } from '../interfaces/nav-item';
import type { NavSection } from '../interfaces/nav-section';

export const NAV_SECTIONS: readonly NavSection[] = [
  {
    label: $localize`Suivi`,
    items: [
      { label: $localize`Tableau de bord`, icon: 'ti ti-layout-dashboard', path: 'tableau-de-bord', phase: 12, description: $localize`Temps de visionnage, lectures, utilisateurs actifs, médias les plus regardés et activité récente.` },
      { label: $localize`En direct`, icon: 'ti ti-broadcast', path: 'direct', phase: 13, description: $localize`Les lectures en cours, actualisées automatiquement : média, utilisateur, progression, appareil et qualité.` },
      { label: $localize`Historique`, icon: 'ti ti-history', path: 'historique', phase: 14, description: $localize`Toutes les lectures, avec recherche, filtres et détail de chaque session.` },
    ],
  },
  {
    label: $localize`Médias`,
    items: [
      { label: $localize`Films`, icon: 'ti ti-movie', path: 'films', phase: 16, description: $localize`Classements, lectures et informations de chaque film.` },
      { label: $localize`Séries`, icon: 'ti ti-device-tv', path: 'series', phase: 16, description: $localize`Saisons, épisodes vus et statistiques de chaque série.` },
      { label: $localize`Bibliothèques`, icon: 'ti ti-books', path: 'bibliotheques', phase: 17, description: $localize`Contenu, activité et classements de chaque bibliothèque.` },
      { label: $localize`Non regardés`, icon: 'ti ti-eye-off', path: 'non-regardes', phase: 30, description: $localize`Films et séries que personne ne regarde, avec la place qu’ils occupent.` },
    ],
  },
  {
    label: $localize`Analyse`,
    items: [
      { label: $localize`Utilisateurs`, icon: 'ti ti-users', path: 'utilisateurs', phase: 15, description: $localize`Temps et lectures par utilisateur, médias et genres préférés, activité.` },
      { label: $localize`Statistiques`, icon: 'ti ti-chart-bar', path: 'rapports', phase: 18, description: $localize`Évolution par jour, semaine, mois et année, comparaisons et carte de chaleur.` },
    ],
  },
  {
    label: $localize`Administration`,
    items: [
      { label: $localize`Paramètres`, icon: 'ti ti-settings', path: 'parametres', phase: 19, description: $localize`Connexion Jellyfin, synchronisation, seuils statistiques et exclusions.` },
    ],
  },
];

export const NAV_ITEMS: readonly NavItem[] = NAV_SECTIONS.flatMap((section) => section.items);

export const APP_NAME = 'Jellyfin Stat';
export const pageTitle = (label: string) => `${label} · ${APP_NAME}`;
