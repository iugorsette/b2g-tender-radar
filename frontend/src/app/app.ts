import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Session } from './shared/session';

@Component({
  selector: 'radar-app',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <aside class="sidebar">
      <a class="brand" routerLink="/tenders">
        <img class="radar-mark" src="favicon.png" alt="" width="32" height="32">
        <span>Radar de Editais <small>Compras públicas</small></span>
      </a>
      <nav aria-label="Navegação principal">
        <a routerLink="/tenders" routerLinkActive="selected" ariaCurrentWhenActive="page"><span aria-hidden="true">▤</span> Editais</a>
        @if (session.operator()) {
          <a routerLink="/profiles" routerLinkActive="selected" ariaCurrentWhenActive="page"><span aria-hidden="true">◉</span> Monitoramento</a>
        }
      </nav>
      @if (session.access()) {
        <button class="secondary" type="button" (click)="logout()" [disabled]="loggingOut()">Sair</button>
        @if (logoutError()) { <p class="feedback error" role="alert">{{ logoutError() }}</p> }
      }
    </aside>
    <main class="workspace">
      <router-outlet />
    </main>
  `,
})
export class App {
  readonly session = inject(Session);
  readonly loggingOut = signal(false);
  readonly logoutError = signal('');

  logout(): void {
    this.logoutError.set('');
    this.loggingOut.set(true);
    this.session.logout().subscribe({
      next: () => window.location.replace('/login'),
      error: () => {
        this.loggingOut.set(false);
        this.logoutError.set('Não foi possível encerrar a sessão. Tente novamente.');
      },
    });
  }
}
