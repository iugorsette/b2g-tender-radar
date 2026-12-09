import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of, switchMap } from 'rxjs';
import { errorMessage, RadarApi, Snapshot, statusLabel, Tender, TenderVersion } from '../shared/radar-api';
import { TenderSaveButton } from './tender-save-button';

type Detail = { tender: Tender; versions: TenderVersion[] };
const fields: { key: keyof Snapshot; label: string }[] = [
  { key: 'title', label: 'Título' },
  { key: 'description', label: 'Descrição' },
  { key: 'estimatedValue', label: 'Valor estimado' },
  { key: 'uf', label: 'UF' },
  { key: 'sourceUrl', label: 'URL de origem' },
  { key: 'publisher', label: 'Órgão publicador' },
  { key: 'sourceStatus', label: 'Situação no PNCP' },
];

@Component({
  imports: [CurrencyPipe, DatePipe, FormsModule, RouterLink, TenderSaveButton],
  templateUrl: './tender-detail.html',
})
export class TenderDetail {
  private readonly api = inject(RadarApi);
  private readonly route = inject(ActivatedRoute);
  protected readonly fromParticipation = toSignal(this.route.queryParamMap.pipe(map(params => ['saved', 'participations'].includes(params.get('from') ?? ''))));
  readonly data = signal<Detail | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly before = signal<number | null>(null);
  readonly after = signal<number | null>(null);
  readonly statusLabel = statusLabel;

  readonly diff = computed(() => {
    const versions = this.data()?.versions ?? [];
    const previous = versions.find(version => version.revision === this.before());
    const current = versions.find(version => version.revision === this.after());
    if (!previous || !current) return [];

    const changes = fields.filter(field => previous.snapshot[field.key] !== current.snapshot[field.key])
      .map(field => ({
        label: field.label,
        from: this.format(previous.snapshot[field.key]),
        to: this.format(current.snapshot[field.key]),
      }));
    if (previous.status !== current.status) {
      changes.unshift({ label: 'Situação', from: statusLabel[previous.status], to: statusLabel[current.status] });
    }
    return changes;
  });

  constructor() {
    this.route.paramMap.pipe(
      switchMap(params => {
        this.loading.set(true);
        this.error.set('');
        this.data.set(null);
        return this.api.tender(params.get('id')!).pipe(
          map(data => ({ data, error: '' })),
          catchError(error => of({ data: null, error: errorMessage(error, 'Não foi possível carregar o edital.') })),
        );
      }),
      takeUntilDestroyed(),
    ).subscribe(result => {
      this.data.set(result.data);
      this.error.set(result.error);
      this.loading.set(false);
      this.after.set(result.data?.versions[0]?.revision ?? null);
      this.before.set(result.data?.versions[1]?.revision ?? null);
    });
  }

  private format(value: string | number | null): string {
    if (typeof value === 'number') {
      return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
    }
    return value ?? '—';
  }
}
