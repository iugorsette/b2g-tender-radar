import { provideHttpClient } from '@angular/common/http';
import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import { LOCALE_ID } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, Routes } from '@angular/router';
import { App } from './app/app';

registerLocaleData(localePt);

const titleSuffix = ' · Radar de Editais';
const routes: Routes = [
  { path: 'tenders', title: 'Editais' + titleSuffix, loadComponent: () => import('./app/tenders/tender-list').then(m => m.TenderList) },
  { path: 'tenders/:id', title: 'Detalhes do edital' + titleSuffix, loadComponent: () => import('./app/tenders/tender-detail').then(m => m.TenderDetail) },
  { path: 'profiles', title: 'Monitoramento' + titleSuffix, loadComponent: () => import('./app/profiles/profiles').then(m => m.Profiles) },
  { path: '', pathMatch: 'full', redirectTo: 'tenders' },
  { path: '**', redirectTo: 'tenders' },
];

bootstrapApplication(App, {
  providers: [provideRouter(routes), provideHttpClient(), { provide: LOCALE_ID, useValue: 'pt-BR' }],
}).catch(console.error);
