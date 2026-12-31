import type { Type } from '@angular/core';
import type { Routes } from '@angular/router';
import { authGuard, guestGuard, setupGuard } from './core/auth/auth.guards';
import { NAV_ITEMS, pageTitle } from './layout/navigation';

/** Pages déjà construites ; les autres entrées du menu affichent « Bientôt disponible ». */
const PAGES: Record<string, () => Promise<Type<unknown>>> = {
  'tableau-de-bord': () => import('./features/dashboard/dashboard-page/dashboard-page').then((m) => m.DashboardPage),
  direct: () => import('./features/live/live-page/live-page').then((m) => m.LivePage),
  historique: () => import('./features/history/history-page/history-page').then((m) => m.HistoryPage),
  utilisateurs: () => import('./features/users/users-page/users-page').then((m) => m.UsersPage),
  films: () => import('./features/media/catalog-page/catalog-page').then((m) => m.CatalogPage),
  series: () => import('./features/media/catalog-page/catalog-page').then((m) => m.CatalogPage),
  bibliotheques: () => import('./features/libraries/libraries-page/libraries-page').then((m) => m.LibrariesPage),
  'non-regardes': () => import('./features/media/unwatched-page/unwatched-page').then((m) => m.UnwatchedPage),
  rapports: () => import('./features/reports/reports-page/reports-page').then((m) => m.ReportsPage),
  parametres: () => import('./features/settings/settings-page/settings-page').then((m) => m.SettingsPage),
};
const mediaDetail = () => import('./features/media/media-detail-page/media-detail-page').then((m) => m.MediaDetailPage);
const comingSoon = () => import('./features/coming-soon/coming-soon-page/coming-soon-page').then((m) => m.ComingSoonPage);

/**
 * Pages chargées à la demande. Toute l'application exige une session, sauf la connexion et
 * l'assistant de premier lancement (création du compte, puis connexion Jellyfin).
 */
export const routes: Routes = [
  {
    path: 'premier-lancement',
    canActivate: [setupGuard],
    title: pageTitle($localize`Premier lancement`),
    loadComponent: () => import('./features/setup/setup-page/setup-page').then((m) => m.SetupPage),
  },
  {
    path: 'connexion',
    canActivate: [guestGuard],
    title: pageTitle($localize`Connexion`),
    loadComponent: () => import('./features/auth/login-page/login-page').then((m) => m.LoginPage),
  },
  {
    path: 'mot-de-passe-oublie',
    canActivate: [guestGuard],
    title: pageTitle($localize`Mot de passe oublié`),
    loadComponent: () => import('./features/auth/password-reset-page/password-reset-page').then((m) => m.PasswordResetPage),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/shell/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'tableau-de-bord' },
      ...NAV_ITEMS.map((item) => ({
        path: item.path,
        title: pageTitle(item.label),
        data: { navItem: item },
        loadComponent: PAGES[item.path] ?? comingSoon,
      })),
      {
        path: 'historique/:id',
        title: pageTitle($localize`Détail d’une lecture`),
        loadComponent: () => import('./features/history/history-detail-page/history-detail-page').then((m) => m.HistoryDetailPage),
      },
      {
        path: 'utilisateurs/:id',
        title: pageTitle($localize`Fiche d’un utilisateur`),
        loadComponent: () => import('./features/users/user-detail-page/user-detail-page').then((m) => m.UserDetailPage),
      },
      { path: 'films/:id', title: pageTitle($localize`Fiche d’un film`), loadComponent: mediaDetail },
      { path: 'series/:id', title: pageTitle($localize`Fiche d’une série`), loadComponent: mediaDetail },
      // Fiche d'un épisode, sous sa série (le menu « Séries » reste actif).
      { path: 'series/:seriesId/episodes/:id', title: pageTitle($localize`Fiche d’un épisode`), loadComponent: mediaDetail },
      {
        path: 'bibliotheques/:id',
        title: pageTitle($localize`Fiche d’une bibliothèque`),
        loadComponent: () => import('./features/libraries/library-detail-page/library-detail-page').then((m) => m.LibraryDetailPage),
      },
      {
        path: '**',
        title: pageTitle($localize`Page introuvable`),
        loadComponent: () => import('./features/not-found/not-found-page/not-found-page').then((m) => m.NotFoundPage),
      },
    ],
  },
];
