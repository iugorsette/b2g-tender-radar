import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { ActionIcon } from '../shared/action-icon';
import { catchError, exhaustMap, map, merge, of, Subject, timer } from 'rxjs';
import { errorMessage } from '../shared/radar-api';
import { Entry, ParticipationApi } from './participation-api';
import { actions, actionTime, brasiliaOffset, dateInput } from './participation-work';

const dayMs = 24 * 60 * 60 * 1000;

@Component({
  imports: [ActionIcon, DatePipe, RouterLink],
  templateUrl: './participation-agenda.html',
  styleUrl: './participations.css',
})
export class ParticipationAgenda {
  private readonly api = inject(ParticipationApi);
  private readonly records = signal<Entry[]>([]);
  private readonly refresh = new Subject<void>();
  protected readonly now = signal(Date.now());
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly offset = signal(0);
  protected readonly zone = brasiliaOffset;

  private readonly scheduled = computed(() => this.records().flatMap(entry => actions(entry)
    .filter(action => action.at !== null)
    .map(action => ({ action, entry, time: actionTime(action) })))
    .sort((left, right) => left.time - right.time));

  protected readonly week = computed(() => {
    const today = new Date(dateInput(new Date(this.now()).toISOString()).slice(0, 10) + 'T00:00:00-03:00');
    const daysSinceMonday = (today.getUTCDay() + 6) % 7;
    const start = today.getTime() + (7 * this.offset() - daysSinceMonday) * dayMs;
    const end = start + 6 * dayMs;
    const days = Array.from({ length: 7 }, (_, day) => {
      const date = start + day * dayMs;
      return { date, items: this.scheduled().filter(item => item.time >= date && item.time < date + dayMs) };
    }).filter(day => day.items.length);
    return { start, end, days };
  });

  constructor() {
    merge(timer(0, 60000), this.refresh).pipe(
      exhaustMap(() => {
        this.now.set(Date.now());
        return this.api.list().pipe(
          map(records => ({ records, error: '' })),
          catchError(error => of({ records: null, error: errorMessage(error, 'Não foi possível carregar a agenda.') })),
        );
      }),
      takeUntilDestroyed(),
    ).subscribe(({ records, error }) => {
      if (records) this.records.set(records);
      this.error.set(error);
      this.loading.set(false);
    });
  }

  protected changeWeek(offset: number): void {
    this.offset.update(current => current + offset);
  }

  protected reload(): void {
    this.refresh.next();
  }
}
