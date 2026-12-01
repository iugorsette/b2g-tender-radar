import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription, timer } from 'rxjs';
import { errorMessage, MockStage, RadarApi, states, statusLabel, TenderPage } from '../shared/radar-api';

@Component({
  imports: [CurrencyPipe, DatePipe, FormsModule, RouterLink],
  templateUrl: './tender-list.html',
})
export class TenderList {
  private readonly api = inject(RadarApi);
  private readonly destroy = inject(DestroyRef);
  private request?: Subscription;
  private refresh?: Subscription;

  readonly states = states;
  readonly statusLabel = statusLabel;
  readonly result = signal<TenderPage | null>(null);
  readonly loading = signal(true);
  readonly collecting = signal(false);
  readonly notice = signal('');
  readonly listError = signal('');
  readonly collectionError = signal('');
  query = '';
  uf = '';
  status = '';
  stage: MockStage = '';
  private filters = { query: '', uf: '', status: '' };
  private page = 0;

  constructor() {
    this.load(0);
  }

  applyFilters(): void {
    this.filters = { query: this.query.trim(), uf: this.uf, status: this.status };
    this.load(0);
  }

  clearFilters(): void {
    this.query = this.uf = this.status = '';
    this.applyFilters();
  }

  load(page: number, quiet = false): void {
    this.request?.unsubscribe();
    this.page = page;
    this.loading.set(!quiet);
    if (!quiet) this.listError.set('');
    this.request = this.api.tenders(this.filters.query, this.filters.uf, this.filters.status, page)
      .pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next: result => {
          this.result.set(result);
          this.loading.set(false);
          this.listError.set('');
        },
        error: error => {
          this.loading.set(false);
          this.listError.set(errorMessage(error, 'Não foi possível carregar os editais.'));
        },
      });
  }

  collect(): void {
    this.collecting.set(true);
    this.collectionError.set('');
    this.notice.set('');
    this.api.collect(this.result()?.source === 'MOCK' ? this.stage : '').pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: result => {
        this.collecting.set(false);
        const messages = [result.published === 0
          ? 'Nenhum edital encontrado na coleta.'
          : `${result.published} editais enviados para processamento.`];
        if (result.truncated) messages.push('A coleta cobriu parte do recorte configurado.');
        if (result.skipped) messages.push(`Registros com dados incompletos ou inválidos: ${result.skipped}.`);
        this.notice.set(messages.join(' '));
        this.refresh?.unsubscribe();
        this.refresh = timer(400, 1500).pipe(takeUntilDestroyed(this.destroy)).subscribe(index => {
          if (!this.loading()) this.load(this.page, true);
          if (index === 3) this.refresh?.unsubscribe();
        });
      },
      error: error => {
        this.collecting.set(false);
        this.collectionError.set(errorMessage(error, 'Não foi possível iniciar a coleta.'));
      },
    });
  }
}
