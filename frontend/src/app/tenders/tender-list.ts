import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, exhaustMap, filter, of, Subscription, timer } from 'rxjs';
import {
  errorMessage, MockStage, PncpProgress, pncpIsActive, RadarApi, states, statusLabel, Tender, TenderPage, TenderSort, TenderStatus,
} from '../shared/radar-api';
import { Session } from '../shared/session';
import {
  initialTenderListState, readTenderListState, restoreTenderListState, saveTenderListState, tenderListParams, TenderListState,
} from './tender-list-state';
import { formatUpdatedAgo } from './tender-update-time';

@Component({
  imports: [CurrencyPipe, DatePipe, FormsModule, RouterLink],
  templateUrl: './tender-list.html',
})
export class TenderList {
  readonly session = inject(Session);
  private readonly api = inject(RadarApi);
  private readonly destroy = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private request?: Subscription;
  private refresh?: Subscription;
  private readonly listState = signal(initialTenderListState);
  private readonly now = signal(Date.now());

  readonly states = states;
  readonly result = signal<TenderPage | null>(null);
  readonly updatedAgo = computed(() => {
    const now = this.now();
    return new Map(this.result()?.items.map(tender => [tender.id, formatUpdatedAgo(tender.updatedAt, now)]));
  });
  readonly loading = signal(true);
  readonly collecting = signal(false);
  readonly pncpProgress = signal<PncpProgress | null>(null);
  readonly progressError = signal('');
  readonly pncpActive = computed(() => {
    const progress = this.pncpProgress();
    return progress !== null && pncpIsActive(progress);
  });
  readonly notice = signal('');
  readonly listError = signal('');
  readonly collectionError = signal('');
  readonly filtersOpen = signal(false);
  readonly activeFilterCount = computed(() => {
    const { uf, status, sort } = this.listState();
    return Number(!!uf) + Number(!!status) + Number(sort !== 'recent');
  });
  query = '';
  uf = '';
  status: TenderStatus | '' = '';
  sort: TenderSort = 'recent';
  stage: MockStage = '';

  constructor() {
    timer(0, 15_000).pipe(takeUntilDestroyed(this.destroy)).subscribe(() => this.now.set(Date.now()));
    if (this.session.operator()) {
      timer(0, 1500).pipe(
        filter(() => this.result()?.source === 'PNCP' && !this.collecting()),
        exhaustMap(() => this.api.pncpProgress().pipe(catchError(() => {
          this.progressError.set('A atualização do progresso falhou. Tentando novamente…');
          return of(undefined);
        }))),
        takeUntilDestroyed(this.destroy),
      ).subscribe(progress => {
        if (progress === undefined) return;
        this.progressError.set('');
        if (progress && !this.collecting()) this.updateProgress(progress);
      });
    }
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(params => {
      if (!['q', 'uf', 'status', 'sort', 'page'].some(key => params.has(key))) {
        void this.navigate(restoreTenderListState(), true);
        return;
      }
      const state = readTenderListState(params);
      this.listState.set(state);
      const { query, uf, status, sort } = state;
      this.query = query;
      this.uf = uf;
      this.status = status;
      this.sort = sort;
      saveTenderListState(state);
      this.load();
    });
  }

  applyFilters(): void {
    this.filtersOpen.set(false);
    const query = this.query.trim();
    void this.navigate({ query, uf: this.uf, status: this.status, sort: this.sort, page: 0 })
      .then(changed => {
        if (!changed) this.load();
      });
  }

  clearFilters(filterToggle: HTMLButtonElement): void {
    this.query = this.uf = this.status = '';
    this.sort = 'recent';
    if (this.filtersOpen()) filterToggle.focus();
    this.applyFilters();
  }

  goToPage(page: number, resultsTitle: HTMLHeadingElement): void {
    void this.navigate({ ...this.listState(), page }).then(changed => {
      if (changed) resultsTitle.focus();
    });
  }

  tenderStatus(tender: Tender): string {
    if (tender.status === 'SUSPENDED' && tender.snapshot.sourceStatus) {
      return tender.snapshot.sourceStatus;
    }
    return statusLabel[tender.status];
  }

  private navigate(state: TenderListState, replaceUrl = false): Promise<boolean> {
    return this.router.navigate([], {
      relativeTo: this.route, queryParams: tenderListParams(state), replaceUrl,
    });
  }

  private load(quiet = false): void {
    this.request?.unsubscribe();
    const state = this.listState();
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
    if (this.collecting() || this.pncpActive()) return;
    this.collecting.set(true);
    this.collectionError.set('');
    this.notice.set('');
    this.api.collect(this.result()?.source === 'MOCK' ? this.stage : '').pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: result => {
        this.collecting.set(false);
        if ('status' in result) {
          this.updateProgress(result);
          return;
        }
        const messages = [result.published === 0
          ? 'Nenhum edital encontrado na coleta.'
          : `${result.published} editais enviados para processamento.`];
        if (result.truncated) messages.push('A coleta cobriu parte do recorte configurado.');
        if (result.skipped) messages.push(`Registros com dados incompletos ou inválidos: ${result.skipped}.`);
        this.notice.set(messages.join(' '));
        this.refreshResults();
      },
      error: error => {
        this.collecting.set(false);
        this.collectionError.set(errorMessage(error, 'Não foi possível iniciar a coleta.'));
      },
    });
  }

  private updateProgress(progress: PncpProgress): void {
    const previous = this.pncpProgress();
    this.pncpProgress.set(progress);
    const sameRun = previous?.correlationId === progress.correlationId;
    if (sameRun && pncpIsActive(previous) && !pncpIsActive(progress)) {
      this.refreshResults();
    } else if (progress.published > (sameRun ? previous.published : 0) && (!this.request || this.request.closed)) {
      this.load(true);
    }
  }

  private refreshResults(): void {
    this.refresh?.unsubscribe();
    this.refresh = timer(400, 1500).pipe(takeUntilDestroyed(this.destroy)).subscribe(index => {
      if (!this.request || this.request.closed) this.load(true);
      if (index === 3) this.refresh?.unsubscribe();
    });
  }
}
