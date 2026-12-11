import { CurrencyPipe, DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, exhaustMap, filter, of, Subject, Subscription, takeUntil, timer } from 'rxjs';
import { ActionIcon } from '../shared/action-icon';
import {
  errorMessage, MockStage, PncpProgress, pncpIsActive, RadarApi, states, statusLabel, TenderPage,
} from '../shared/radar-api';
import { Session } from '../shared/session';
import { PncpFollow } from './pncp-follow';
import { RelativeTimePipe } from './relative-time.pipe';
import {
  initialTenderFilters, initialTenderListState, readTenderListState, restoreTenderListState, saveTenderListState,
  tenderListKeys, tenderListParams, tenderPageSizes, TenderFilters, TenderListState,
} from './tender-list-state';
import {
  expandStates, formatFilterValue, formatMaskedValue, isInverted, maxMunicipalities, Municipality,
  normalizeMunicipalityQuery, parseMaskedValue, regions, toggleSelection,
} from './tender-filter-values';
import { TenderStatusPipe } from './tender-status.pipe';
import { TenderSaveButton } from './tender-save-button';

type LocationFilter = 'regions' | 'ufs' | 'municipalities';
type ValueFilter = 'minValue' | 'maxValue';
type FilterChip =
  | { key: LocationFilter; value: string; label: string }
  | { key: 'value' | 'status' | 'sort'; label: string };

const municipalityCollator = new Intl.Collator('pt-BR');

@Component({
  imports: [ActionIcon, CurrencyPipe, DatePipe, FormsModule, RelativeTimePipe, RouterLink, TenderSaveButton, TenderStatusPipe],
  templateUrl: './tender-list.html',
})
export class TenderList {
  readonly session = inject(Session);
  private readonly api = inject(RadarApi);
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly follow = inject(PncpFollow);
  private request?: Subscription;
  private refresh?: Subscription;
  private readonly listState = signal(initialTenderListState);
  private readonly latestPncpProgress = signal<PncpProgress | null>(null);
  private readonly collectionRequested = new Subject<void>();
  private readonly progressPollingFailed = signal(false);
  protected readonly now = signal(Date.now());

  readonly states = states;
  readonly regions = regions;
  readonly municipalityLimit = maxMunicipalities;
  readonly pageSizes = tenderPageSizes;
  readonly pageSize = computed(() => this.listState().size);
  readonly result = signal<TenderPage | null>(null);
  readonly loading = signal(true);
  readonly collecting = signal(false);
  readonly pncpProgress = computed(() => {
    const latest = this.latestPncpProgress();
    return latest?.correlationId === this.follow.correlationId() ? latest : null;
  });
  readonly pncpActive = computed(() => {
    const progress = this.pncpProgress();
    return progress !== null && pncpIsActive(progress);
  });
  readonly progressError = computed(() =>
    this.progressPollingFailed() && this.follow.correlationId() !== null
      && (this.pncpActive() || this.latestPncpProgress() === null),
  );
  readonly notice = signal('');
  readonly listError = signal('');
  readonly collectionError = signal('');
  readonly filtersOpen = signal(false);
  readonly filterDraft = signal(initialTenderFilters);
  readonly catalogLoading = signal(false);
  readonly catalogError = signal(false);
  private readonly catalog = signal<Municipality[] | null>(null);
  private readonly catalogByCode = computed(() => new Map(this.catalog()?.map(city => [city[0], city])));
  readonly municipalityQuery = signal('');
  readonly searchingMunicipalities = computed(() => this.normalizedMunicipalityQuery().length >= 2);
  private readonly normalizedMunicipalityQuery = computed(() => normalizeMunicipalityQuery(this.municipalityQuery()));
  private readonly indexedMunicipalities = computed(() => this.catalog()?.map(([code, name, uf]) => ({
    code, label: `${name}/${uf}`, searchable: normalizeMunicipalityQuery(`${name} ${uf}`),
  })) ?? []);
  readonly municipalityMatches = computed(() => {
    const query = this.normalizedMunicipalityQuery();
    if (!this.searchingMunicipalities()) return { items: [], hasMore: false };
    const found = this.indexedMunicipalities()
      .filter(city => city.searchable.includes(query) || city.code.startsWith(query)).slice(0, 26);
    const selected = new Set(this.filterDraft().municipalities);
    return {
      items: found.slice(0, 25).map(city => ({ ...city, checked: selected.has(city.code) })),
      hasMore: found.length > 25,
    };
  });
  readonly selectedMunicipalities = computed(() => this.filterDraft().municipalities.map(code => ({
    code, label: this.municipalityLabel(code),
  })));
  readonly filterChips = computed(() => {
    const { regions: selectedRegions, ufs, municipalities, minValue, maxValue, status, sort } = this.listState();
    const chips: FilterChip[] = [];
    for (const region of regions) {
      if (selectedRegions.includes(region.code)) chips.push({ key: 'regions', value: region.code, label: region.label });
    }
    for (const uf of ufs) chips.push({ key: 'ufs', value: uf, label: uf });
    for (const code of municipalities) chips.push({ key: 'municipalities', value: code, label: this.municipalityLabel(code) });
    if (minValue || maxValue) {
      const label = minValue && maxValue ? `${formatFilterValue(minValue)} a ${formatFilterValue(maxValue)}`
        : minValue ? `A partir de ${formatFilterValue(minValue)}` : `Até ${formatFilterValue(maxValue)}`;
      chips.push({ key: 'value', label });
    }
    if (status) {
      const label = status === 'SUSPENDED' && this.result()?.source === 'PNCP' ? 'Interrompido' : statusLabel[status];
      chips.push({ key: 'status', label });
    }
    if (sort === 'oldest') chips.push({ key: 'sort', label: 'Mais antigas' });
    return chips;
  });
  readonly maskedValues = computed(() => ({
    minValue: formatMaskedValue(this.filterDraft().minValue),
    maxValue: formatMaskedValue(this.filterDraft().maxValue),
  }));
  readonly rangeError = computed(() => {
    const { minValue, maxValue } = this.filterDraft();
    return isInverted(minValue, maxValue) ? 'O valor mínimo deve ser menor ou igual ao máximo.' : '';
  });
  query = '';
  stage: MockStage = '';

  constructor() {
    timer(0, 15_000).pipe(takeUntilDestroyed(this.destroy)).subscribe(() => this.now.set(Date.now()));
    if (this.session.operator()) {
      timer(0, 1500).pipe(
        filter(() => this.result()?.source === 'PNCP' && !this.collecting()),
        exhaustMap(() => this.api.pncpProgress().pipe(
          catchError(() => of(undefined)),
          takeUntil(this.collectionRequested),
        )),
        takeUntilDestroyed(this.destroy),
      ).subscribe(progress => {
        this.progressPollingFailed.set(progress === undefined);
        if (progress) this.updateProgress(progress);
        if (progress === null) this.latestPncpProgress.set(null);
      });
    }
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(params => {
      if (!tenderListKeys.some(key => params.has(key))) {
        void this.navigate(restoreTenderListState(), true);
        return;
      }
      const state = readTenderListState(params);
      if (state.query !== this.listState().query) this.query = state.query;
      this.listState.set(state);
      if (state.municipalities.length) this.loadMunicipalities();
      saveTenderListState(state);
      this.load();
    });
  }

  submitSearch(): void {
    this.query = this.query.trim();
    this.submitState({ ...this.listState(), query: this.query });
  }

  openFilters(drawer: HTMLDialogElement): void {
    const { regions, ufs, municipalities, minValue, maxValue, status, sort } = this.listState();
    this.filterDraft.set({ regions, ufs, municipalities, status, sort, minValue, maxValue });
    this.municipalityQuery.set('');
    this.loadMunicipalities();
    drawer.showModal();
    this.filtersOpen.set(true);
  }

  onFiltersClosed(trigger: HTMLButtonElement): void {
    this.filtersOpen.set(false);
    trigger.focus();
  }

  setFilter<K extends keyof TenderFilters>(key: K, value: TenderFilters[K]): void {
    this.filterDraft.update(draft => ({ ...draft, [key]: value }));
  }

  prepareValueEdit(event: InputEvent, input: HTMLInputElement): void {
    if (event.inputType === 'insertText' && event.data && /\D/.test(event.data)) {
      event.preventDefault();
      return;
    }
    const caret = input.selectionStart;
    if (caret === null || caret !== input.selectionEnd) return;
    if (event.inputType === 'deleteContentBackward' && /[.,]/.test(input.value.charAt(caret - 1))) {
      input.setSelectionRange(Math.max(0, caret - 2), caret);
    } else if (event.inputType === 'deleteContentForward' && /[.,]/.test(input.value.charAt(caret))) {
      input.setSelectionRange(caret, caret + 2);
    }
  }

  updateValue(key: ValueFilter, input: HTMLInputElement, event: Event): void {
    const previous = this.filterDraft()[key];
    const raw = input.value;
    const caret = input.selectionStart ?? raw.length;
    const digitsAfterCaret = raw.slice(caret).replace(/\D/g, '').length;
    const parsed = parseMaskedValue(raw);
    const clearingZero = parsed === '0' && (event as InputEvent).inputType?.startsWith('delete');
    const next = clearingZero ? '' : parsed ?? previous;
    const formatted = formatMaskedValue(next);
    if (input.value !== formatted) {
      input.value = formatted;
      let position = formatted.length;
      let remaining = digitsAfterCaret;
      while (position > 0 && remaining > 0) {
        if (/\d/.test(formatted.charAt(--position))) remaining--;
      }
      input.setSelectionRange(position, position);
    }
    if (next !== previous) this.setFilter(key, next);
  }

  toggleLocation(key: LocationFilter, value: string): void {
    const selected = this.filterDraft()[key];
    if (key === 'municipalities' && selected.length >= maxMunicipalities && !selected.includes(value)) return;
    this.setFilter(key, toggleSelection(selected, value));
  }

  clearFilters(): void {
    this.filterDraft.set(initialTenderFilters);
    this.municipalityQuery.set('');
  }

  applyFilters(drawer: HTMLDialogElement): void {
    if (this.rangeError()) return;
    drawer.close();
    this.submitState({ ...this.listState(), ...this.filterDraft() });
  }

  removeFilter(chip: FilterChip, trigger: HTMLButtonElement): void {
    const state = this.listState();
    switch (chip.key) {
      case 'regions':
      case 'ufs':
      case 'municipalities':
        this.submitState({ ...state, [chip.key]: state[chip.key].filter(value => value !== chip.value) });
        break;
      case 'value': this.submitState({ ...state, minValue: '', maxValue: '' }); break;
      case 'status': this.submitState({ ...state, status: '' }); break;
      case 'sort': this.submitState({ ...state, sort: 'recent' }); break;
    }
    trigger.focus();
  }

  loadMunicipalities(): void {
    if (this.catalog() || this.catalogLoading()) return;
    this.catalogLoading.set(true);
    this.catalogError.set(false);
    this.http.get<Municipality[]>('municipios-ibge.json').pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: catalog => {
        this.catalog.set(catalog.sort((left, right) =>
          municipalityCollator.compare(left[1], right[1]) || left[2].localeCompare(right[2])));
        this.catalogLoading.set(false);
      },
      error: () => {
        this.catalogLoading.set(false);
        this.catalogError.set(true);
      },
    });
  }

  private municipalityLabel(code: string): string {
    const city = this.catalogByCode().get(code);
    return city ? `${city[1]}/${city[2]}` : code;
  }

  private submitState(state: TenderListState): void {
    void this.navigate({ ...state, page: 0 }).then(changed => {
      if (!changed) this.load();
    });
  }

  goToPage(page: number, resultsTitle: HTMLHeadingElement): void {
    void this.navigate({ ...this.listState(), page }).then(changed => {
      if (changed) resultsTitle.focus();
    });
  }

  changePageSize(size: TenderListState['size']): void {
    void this.navigate({ ...this.listState(), size, page: 0 });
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
    this.request = this.api.tenders({ ...state, ufs: expandStates(state.ufs, state.regions) }, quiet)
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
    this.collectionError.set('');
    this.notice.set('');
    const current = this.latestPncpProgress();
    if (this.result()?.source === 'PNCP' && current && pncpIsActive(current)) {
      this.follow.correlationId.set(current.correlationId);
      return;
    }
    this.collecting.set(true);
    this.collectionRequested.next();
    this.api.collect(this.result()?.source === 'MOCK' ? this.stage : '').pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: result => {
        this.collecting.set(false);
        if ('status' in result) {
          this.follow.correlationId.set(result.correlationId);
          this.progressPollingFailed.set(false);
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
    const previous = this.latestPncpProgress();
    this.latestPncpProgress.set(progress);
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
