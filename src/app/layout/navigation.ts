import type { NavItem } from '../interfaces/nav-item';
import type { NavSection } from '../interfaces/nav-section';

export const NAV_SECTIONS: readonly NavSection[] = [
  {
    label: 'Suivi',
    items: [
      { label: 'Tableau de bord', icon: 'ti ti-layout-dashboard', path: 'tableau-de-bord', phase: 12, description: "Temps de visionnage, lectures, utilisateurs actifs, médias les plus regardés et activité récente." },
      { label: 'En direct', icon: 'ti ti-broadcast', path: 'direct', phase: 13, description: 'Les lectures en cours, actualisées automatiquement : média, utilisateur, progression, appareil et qualité.' },
      { label: 'Historique', icon: 'ti ti-history', path: 'historique', phase: 14, description: 'Toutes les lectures, avec recherche, filtres et détail de chaque session.' },
    ],
  },
  {
    label: 'Médias',
    items: [
      { label: 'Films', icon: 'ti ti-movie', path: 'films', phase: 16, description: 'Classements, lectures et informations de chaque film.' },
      { label: 'Séries', icon: 'ti ti-device-tv', path: 'series', phase: 16, description: 'Saisons, épisodes vus et statistiques de chaque série.' },
      { label: 'Bibliothèques', icon: 'ti ti-books', path: 'bibliotheques', phase: 17, description: 'Contenu, activité et classements de chaque bibliothèque.' },
    ],
  },
  {
    label: 'Analyse',
    items: [
      { label: 'Utilisateurs', icon: 'ti ti-users', path: 'utilisateurs', phase: 15, description: 'Temps et lectures par utilisateur, médias et genres préférés, activité.' },
      { label: 'Statistiques', icon: 'ti ti-chart-bar', path: 'rapports', phase: 18, description: 'Évolution par jour, semaine, mois et année, comparaisons et carte de chaleur.' },
    ],
  },
  {
    label: 'Administration',
    items: [
      { label: 'Paramètres', icon: 'ti ti-settings', path: 'parametres', phase: 19, description: 'Connexion Jellyfin, synchronisation, seuils statistiques et exclusions.' },
    ],
  },
];

export const NAV_ITEMS: readonly NavItem[] = NAV_SECTIONS.flatMap((section) => section.items);

export const APP_NAME = 'Jellyfin Stat';
export const pageTitle = (label: string) => `${label} · ${APP_NAME}`;
