import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ActionIcon } from './shared/action-icon';
import { Session } from './shared/session';

const sidebarStorageKey = 'radar.sidebarCollapsed';

@Component({
  selector: 'radar-app',
  imports: [ActionIcon, RouterLink, RouterLinkActive, RouterOutlet],
  host: {
    '[class.authenticated]': 'session.access() !== null',
    '[class.sidebar-collapsed]': 'sidebarCollapsed()',
  },
  template: `
    @if (session.access()) {
      <aside class="sidebar">
        <a class="brand" routerLink="/tenders" aria-label="Radar de Editais">
          <img class="radar-mark" src="favicon.png" alt="" width="32" height="32">
          <span class="brand-label">Radar de Editais <small>Compras públicas</small></span>
        </a>
        <nav id="sidebar-nav" aria-label="Navegação principal">
          <a routerLink="/tenders" routerLinkActive="selected" ariaCurrentWhenActive="page" aria-label="Editais" title="Editais">
            <svg class="sidebar-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
              <path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z M14 3v5h5 M8 12h8 M8 16h8"/>
            </svg>
            <span class="sidebar-link-label">Editais</span>
          </a>
          <a routerLink="/participations" routerLinkActive="selected" ariaCurrentWhenActive="page" aria-label="Gestão de Editais" title="Gestão de Editais">
            <svg class="sidebar-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="1.7" stroke-linejoin="round">
              <path d="M6 4h12v17l-6-4-6 4V4Z"/>
            </svg>
            <span class="sidebar-link-label">Gestão de Editais</span>
          </a>
          <a routerLink="/agenda" routerLinkActive="selected" ariaCurrentWhenActive="page" aria-label="Agenda" title="Agenda">
            <svg class="sidebar-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
              <rect x="4" y="6" width="16" height="15" rx="2"/>
              <path d="M8 3v6m8-6v6M4 11h16m-11 5h2m3 0h2"/>
            </svg>
            <span class="sidebar-link-label">Agenda</span>
          </a>
          @if (session.operator()) {
            <a routerLink="/profiles" routerLinkActive="selected" ariaCurrentWhenActive="page" aria-label="Monitoramento" title="Monitoramento">
              <svg class="sidebar-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4"/>
              </svg>
              <span class="sidebar-link-label">Monitoramento</span>
            </a>
          }
        </nav>
        <button class="sidebar-toggle icon-button" type="button" aria-controls="sidebar-nav"
          [attr.aria-expanded]="!sidebarCollapsed()" [attr.title]="sidebarToggleLabel()"
          [attr.aria-label]="sidebarToggleLabel()" (click)="toggleSidebar()">
          <svg [radarIcon]="sidebarCollapsed() ? 'chevron-right' : 'chevron-left'"></svg>
        </button>
        <div class="sidebar-account">
          <span class="account-role">{{ session.operator() ? 'Operador' : 'Leitor' }}</span>
          <button class="account-logout" type="button" (click)="logout()" [disabled]="loggingOut()"
            [attr.aria-label]="loggingOut() ? 'Saindo…' : 'Sair'" title="Sair">
            <svg class="logout-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
              <path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5 M10 12h10 M16 8l4 4-4 4"/>
            </svg>
            <span class="logout-label">{{ loggingOut() ? 'Saindo…' : 'Sair' }}</span>
          </button>
        </div>
      </aside>
    }
    <main class="workspace">
      @if (logoutError()) { <p class="feedback error" role="alert">{{ logoutError() }}</p> }
      <router-outlet />
    </main>
  `,
})
export class App {
  readonly session = inject(Session);
  readonly sidebarCollapsed = signal(this.restoreSidebar());
  readonly sidebarToggleLabel = computed(() => this.sidebarCollapsed() ? 'Expandir menu' : 'Recolher menu');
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

  toggleSidebar(): void {
    const collapsed = !this.sidebarCollapsed();
    this.sidebarCollapsed.set(collapsed);
    try {
      localStorage.setItem(sidebarStorageKey, String(collapsed));
    } catch {
      // The current page can still change the menu when storage is disabled.
    }
  }

  private restoreSidebar(): boolean {
    try {
      return localStorage.getItem(sidebarStorageKey) === 'true';
    } catch {
      return false;
    }
  }
}
