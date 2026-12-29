import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'day',
    title: 'Day · Covers',
    loadComponent: () => import('./day/day-page').then((m) => m.DayPage),
  },
  {
    path: 'tables',
    title: 'Tables · Covers',
    loadComponent: () => import('./tables/tables-page').then((m) => m.TablesPage),
  },
  {
    path: 'reservations',
    title: 'Reservations · Covers',
    loadComponent: () =>
      import('./all-reservations/all-reservations-page').then((m) => m.AllReservationsPage),
  },
  {
    path: 'analytics',
    title: 'Analytics · Covers',
    loadComponent: () => import('./analytics/analytics-page').then((m) => m.AnalyticsPage),
  },
  { path: '**', redirectTo: 'day' },
];
