import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, timer } from 'rxjs';
import { errorMessage, MockStage, RadarApi, states, statusLabel, TenderPage, TenderSort, TenderStatus } from '../shared/radar-api';
import {
  initialTenderListState, readTenderListState, restoreTenderListState, saveTenderListState, tenderListParams, TenderListState,
} from './tender-list-state';

@Component({
  imports: [CurrencyPipe, DatePipe, FormsModule, RouterLink],
  templateUrl: './tender-list.html',
})
export class TenderList {
  private readonly api = inject(RadarApi);
  private readonly destroy = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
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
  status: TenderStatus | '' = '';
  sort: TenderSort = 'recent';
  stage: MockStage = '';
  private listState = initialTenderListState;

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(params => {
      if (!['q', 'uf', 'status', 'sort', 'page'].some(key => params.has(key))) {
        void this.navigate(restoreTenderListState(), true);
        return;
      }
      this.listState = readTenderListState(params);
      const { query, uf, status, sort } = this.listState;
      this.query = query;
      this.uf = uf;
      this.status = status;
      this.sort = sort;
      saveTenderListState(this.listState);
      this.load();
    });
  }

  applyFilters(): void {
    const query = this.query.trim();
    void this.navigate({ query, uf: this.uf, status: this.status, sort: this.sort, page: 0 })
      .then(changed => {
        if (!changed) this.load();
      });
  }

  clearFilters(): void {
    this.query = this.uf = this.status = '';
    this.sort = 'recent';
    this.applyFilters();
  }

  goToPage(page: number): void {
    void this.navigate({ ...this.listState, page });
  }

  private navigate(state: TenderListState, replaceUrl = false): Promise<boolean> {
    return this.router.navigate([], {
      relativeTo: this.route, queryParams: tenderListParams(state), replaceUrl,
    });
  }

  private load(quiet = false): void {
    this.request?.unsubscribe();
    const state = this.listState;
    this.loading.set(!quiet);
    if (!quiet) this.listError.set('');
    this.request = this.api.tenders(state.query, state.uf, state.status, state.page, state.sort, quiet)
      .pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next: result => {
          const lastPage = Math.max(0, result.totalPages - 1);
          if (state.page > lastPage) {
            void this.navigate({ ...state, page: lastPage }, true);
            return;
          }
          this.result.set(result);
          this.loading.set(false);
          this.listError.set('');
        },
        error: error => {
          if (!quiet) this.result.set(null);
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
          if (!this.request || this.request.closed) this.load(true);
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
