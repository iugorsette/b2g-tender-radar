import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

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
        <a routerLink="/profiles" routerLinkActive="selected" ariaCurrentWhenActive="page"><span aria-hidden="true">◉</span> Monitoramento</a>
      </nav>
    </aside>
    <main class="workspace">
      <router-outlet />
    </main>
  `,
})
export class App {}
