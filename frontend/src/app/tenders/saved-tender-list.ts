import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SavedTenders } from './saved-tenders';

@Component({
  imports: [RouterLink],
  template: `
    <header class="page-header"><h1>Meus editais</h1></header>
    @if (failed()) {
      <p class="feedback error" role="alert">Não foi possível remover o edital neste navegador.</p>
    }
    <section class="panel" aria-label="Editais salvos">
      @if (storage.items().length) {
        <ul class="record-list saved-tender-list">
          @for (item of storage.items(); track item.id) {
            <li>
              <div>
                <a class="row-title tender-title" [routerLink]="['/tenders', item.id]" [queryParams]="{ from: 'saved' }">
                  {{ item.title }}
                </a>
                <p>{{ item.subtitle }} · {{ item.uf }}</p>
              </div>
              <button type="button" class="secondary" [attr.aria-label]="'Remover ' + item.title + ' dos salvos'"
                (click)="remove(item.id)">Remover</button>
            </li>
          }
        </ul>
      } @else {
        <div class="empty">
          <p>Você ainda não salvou nenhum edital.</p>
          <a class="action-link secondary" routerLink="/tenders">Ver editais</a>
        </div>
      }
    </section>
  `,
})
export class SavedTenderList {
  protected readonly storage = inject(SavedTenders);
  protected readonly failed = signal(false);

  protected remove(id: string): void {
    this.failed.set(!this.storage.remove(id));
  }
}
