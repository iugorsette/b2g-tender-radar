import { Component, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { ParticipationApi } from '../participations/participation-api';
import { errorMessage, Tender } from '../shared/radar-api';

@Component({
  selector: 'radar-tender-save',
  template: `
    <button type="button" class="secondary tender-save-button" [class.icon-only]="compact()"
      [attr.aria-label]="'Acompanhar edital: ' + tender().snapshot.title"
      title="Acompanhar edital" [disabled]="pending()" (click)="follow()">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.7" stroke-linejoin="round">
        <path d="M8 4H5v16h14V4h-3M8 3h8v4H8zM8 13l2 2 5-5"/>
      </svg>
      @if (!compact()) { <span>{{ pending() ? 'Abrindo ficha…' : 'Acompanhar edital' }}</span> }
    </button>
    @if (error()) { <p class="feedback error tender-save-error" role="alert">{{ error() }}</p> }
  `,
})
export class TenderSaveButton {
  private readonly api = inject(ParticipationApi);
  private readonly router = inject(Router);
  private readonly untilDestroyed = takeUntilDestroyed();
  readonly tender = input.required<Tender>();
  readonly compact = input(false);
  protected readonly pending = signal(false);
  protected readonly error = signal('');

  protected follow(): void {
    const id = this.tender().id;
    this.pending.set(true);
    this.error.set('');
    this.api.follow(id).pipe(this.untilDestroyed).subscribe({
      next: () => {
        void this.router.navigate(['/participations', id]).finally(() => this.pending.set(false));
      },
      error: error => {
        this.error.set(errorMessage(error, 'Não foi possível acompanhar o edital.'));
        this.pending.set(false);
      },
    });
  }
}
