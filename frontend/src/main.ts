import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import { inject, LOCALE_ID, provideAppInitializer } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, Routes } from '@angular/router';
import { App } from './app/app';
import type { ParticipationDetail } from './app/participations/participation-detail';
import { requireAuthenticated, requireGuest, requireOperator, requireSession, Session } from './app/shared/session';

registerLocaleData(localePt);

const titleSuffix = ' · Radar de Editais';
const routes: Routes = [
  { path: 'login', title: 'Entrar' + titleSuffix, canActivate: [requireGuest], loadComponent: () => import('./app/login/login').then(m => m.Login) },
  { path: 'tenders', title: 'Editais' + titleSuffix, loadComponent: () => import('./app/tenders/tender-list').then(m => m.TenderList) },
  { path: 'tenders/:id', title: 'Detalhes do edital' + titleSuffix, loadComponent: () => import('./app/tenders/tender-detail').then(m => m.TenderDetail) },
  { path: 'saved-tenders', pathMatch: 'full', redirectTo: 'participations' },
  {
    path: 'participations', title: 'Gestão de Editais' + titleSuffix, canActivate: [requireAuthenticated],
    loadComponent: () => import('./app/participations/participation-list').then(m => m.ParticipationList),
    children: [
      {
        path: ':id', title: 'Detalhes do edital' + titleSuffix,
        canDeactivate: [(component: ParticipationDetail) => component.canLeave()],
        loadComponent: () => import('./app/participations/participation-detail').then(m => m.ParticipationDetail),
      },
    ],
  },
  { path: 'agenda', title: 'Agenda' + titleSuffix, canActivate: [requireAuthenticated], loadComponent: () => import('./app/participations/participation-agenda').then(m => m.ParticipationAgenda) },
  { path: 'profiles', title: 'Monitoramento' + titleSuffix, canActivate: [requireOperator], loadComponent: () => import('./app/profiles/profiles').then(m => m.Profiles) },
  { path: '', pathMatch: 'full', redirectTo: 'tenders' },
  { path: '**', redirectTo: 'tenders' },
];

bootstrapApplication(App, {
  providers: [
    provideRouter(routes), provideHttpClient(withInterceptors([requireSession])),
    provideAppInitializer(() => inject(Session).initialize()),
    { provide: LOCALE_ID, useValue: 'pt-BR' },
  ],
}).catch(console.error);
