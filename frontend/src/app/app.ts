import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Session } from './shared/session';

const sidebarStorageKey = 'radar.sidebarCollapsed';

@Component({
  selector: 'radar-app',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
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
        <button class="sidebar-toggle" type="button" aria-controls="sidebar-nav"
          [attr.aria-expanded]="!sidebarCollapsed()" [attr.title]="sidebarToggleLabel()"
          [attr.aria-label]="sidebarToggleLabel()" (click)="toggleSidebar()">
          <span class="sidebar-chevron" aria-hidden="true"></span>
          <span class="sidebar-toggle-label">{{ sidebarToggleLabel() }}</span>
        </button>
        <nav id="sidebar-nav" aria-label="Navegação principal">
          <a routerLink="/tenders" routerLinkActive="selected" ariaCurrentWhenActive="page" aria-label="Editais" title="Editais">
            <span class="sidebar-icon" aria-hidden="true">▤</span><span class="sidebar-link-label">Editais</span>
          </a>
          @if (session.operator()) {
            <a routerLink="/profiles" routerLinkActive="selected" ariaCurrentWhenActive="page" aria-label="Monitoramento" title="Monitoramento">
              <span class="sidebar-icon" aria-hidden="true">◉</span><span class="sidebar-link-label">Monitoramento</span>
            </a>
          }
        </nav>
        <div class="sidebar-account">
          <span class="account-role">{{ session.operator() ? 'Operador' : 'Leitor' }}</span>
          <button class="account-logout" type="button" (click)="logout()" [disabled]="loggingOut()">
            {{ loggingOut() ? 'Saindo…' : 'Sair' }}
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
