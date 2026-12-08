import { Component, computed, inject, input, signal } from '@angular/core';
import { Tender } from '../shared/radar-api';
import { SavedTenders } from './saved-tenders';

@Component({
  selector: 'radar-tender-save',
  template: `
    <button type="button" class="secondary tender-save-button" [class.icon-only]="compact()"
      [attr.aria-pressed]="saved()" [attr.aria-label]="'Salvar edital: ' + tender().snapshot.title"
      [attr.title]="saved() ? 'Remover dos salvos' : 'Salvar edital'" (click)="toggle()">
      <svg aria-hidden="true" viewBox="0 0 24 24" [attr.fill]="saved() ? 'currentColor' : 'none'"
        stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
        <path d="M6 4h12v17l-6-4-6 4V4Z"/>
      </svg>
      @if (!compact()) { <span>{{ saved() ? 'Edital salvo' : 'Salvar edital' }}</span> }
    </button>
    @if (failed()) { <p class="feedback error tender-save-error" role="alert">Não foi possível atualizar Meus editais neste navegador.</p> }
  `,
})
export class TenderSaveButton {
  private readonly storage = inject(SavedTenders);
  readonly tender = input.required<Tender>();
  readonly compact = input(false);
  protected readonly saved = computed(() => this.storage.ids().has(this.tender().id));
  protected readonly failed = signal(false);

  protected toggle(): void {
    const tender = this.tender();
    const updated = this.saved() ? this.storage.remove(tender.id) : this.storage.save(tender);
    this.failed.set(!updated);
  }
}
