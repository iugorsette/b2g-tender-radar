import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, DestroyRef, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { catchError, from, map, mergeMap, of, toArray } from 'rxjs';
import { errorMessage } from '../shared/radar-api';
import { SavedTenders } from '../tenders/saved-tenders';
import { Entry, ParticipationApi, Stage, stages } from './participation-api';
import { actions, actionTime, brasiliaOffset, interrupted, needsReview, officialStatus, resultSummary } from './participation-work';

type View = 'kanban' | 'list';
const viewKey = 'radar.participations.view';

@Component({
  selector: 'radar-participations',
  imports: [DatePipe, RouterLink, RouterOutlet],
  host: { '[class.kanban-layout]': "view() === 'kanban'" },
  templateUrl: './participation-list.html',
  styleUrl: './participations.css',
})
export class ParticipationList {
  private readonly api = inject(ParticipationApi);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly board = viewChild<ElementRef<HTMLElement>>('boardViewport');
  private boardScroll: { left: number; columns: number[] } | null = null;
  private pageScroll = 0;
  private readonly destroyRef = inject(DestroyRef);
  private readonly legacy = inject(SavedTenders);
  protected readonly records = signal<Entry[]>([]);
  protected readonly loading = signal(true);
  protected readonly message = signal('');
  protected readonly error = signal('');
  protected readonly importing = signal(false);
  protected readonly view = signal<View>(this.restoreView());
  private readonly stageOptions = Object.keys(stages) as Stage[];
  protected readonly dragging = signal<string | null>(null);
  protected readonly dropStage = signal<Stage | null>(null);
  protected readonly moving = signal<string | null>(null);
  protected readonly stages = stages;
  protected readonly zone = brasiliaOffset;
  protected readonly today = signal(new Date());

  protected readonly importable = computed(() => {
    const followed = new Set(this.records().map(entry => entry.tenderId));
    return this.legacy.items().filter(item => !followed.has(item.id));
  });

  protected readonly rows = computed(() => this.records().map(entry => {
    const next = actions(entry).at(0);
    return {
      entry, next, overdue: actionTime(next) < this.today().getTime(),
      status: officialStatus(entry), interrupted: interrupted(entry), review: needsReview(entry),
      result: resultSummary(entry.work),
    };
  }).sort((left, right) => actionTime(left.next) - actionTime(right.next)));

  protected readonly columns = computed(() => {
    const rows = this.rows();
    return this.stageOptions.map(stage => ({
      stage, cards: rows.filter(row => row.entry.work.stage === stage),
    }));
  });

  protected readonly groups = computed(() => this.columns().filter(column => column.cards.length));

  constructor() {
    this.load();
    const clock = window.setInterval(() => {
      this.today.set(new Date());
      if (!this.importing() && !this.loading() && !this.moving()) {
        this.refreshList();
      }
    }, 60000);
    this.destroyRef.onDestroy(() => window.clearInterval(clock));
  }

  protected selectView(view: View): void {
    this.view.set(view);
    try {
      localStorage.setItem(viewKey, view);
    } catch {
      // The current view stays selected when storage is unavailable.
    }
  }

  protected startDrag(event: DragEvent, entry: Entry): void {
    if (!event.dataTransfer || this.moving()) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', entry.tenderId);
    this.dragging.set(entry.tenderId);
  }

  protected dragOver(event: DragEvent, stage: Stage): void {
    if (!event.dataTransfer || !this.dragging() || this.moving()) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    this.dropStage.set(stage);
  }

  protected drop(event: DragEvent, stage: Stage): void {
    const id = this.dragging();
    this.endDrag();
    if (!id) return;
    event.preventDefault();
    const entry = this.records().find(record => record.tenderId === id);
    if (entry) this.move(entry, stage);
  }

  protected endDrag(): void {
    this.dragging.set(null);
    this.dropStage.set(null);
  }

  private move(entry: Entry, stage: Stage): void {
    if (entry.work.stage === stage || this.moving()) return;
    const { work } = entry;
    const submitted = work.items.filter(item => item.submitted);
    const needsSubmission = (stage === 'SUBMITTED' || stage === 'FOLLOWING') && (!work.sentAt || !submitted.length);
    const needsOutcome = stage === 'CLOSED' && (submitted.length
      ? submitted.some(item => !item.outcome) : !work.closeReason?.trim());

    if (needsSubmission || needsOutcome) {
      void this.router.navigate(['/participations', entry.tenderId], { queryParams: { etapa: stage } });
      return;
    }

    this.moving.set(entry.tenderId);
    this.error.set('');
    this.message.set('');
    this.api.save(entry, { ...work, stage }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: details => {
        this.records.update(records => records.map(record => record.tenderId === entry.tenderId ? details.entry : record));
        this.moving.set(null);
        this.message.set(`Edital movido para ${stages[stage]}.`);
      },
      error: error => {
        this.error.set(errorMessage(error, 'Não foi possível mover o edital.'));
        this.moving.set(null);
        if (error instanceof HttpErrorResponse && error.status === 409) {
          this.refreshList();
        }
      },
    });
  }

  protected rememberScroll(): void {
    const board = this.board()?.nativeElement;
    this.boardScroll = board ? {
      left: board.scrollLeft,
      columns: Array.from(board.querySelectorAll<HTMLElement>('.kanban-cards'), column => column.scrollTop),
    } : null;
    this.pageScroll = window.scrollY;
  }

  protected closeDetails(): void {
    const boardScroll = this.boardScroll;
    const pageScroll = this.pageScroll;
    this.refreshList();
    afterNextRender(() => {
      const board = this.board()?.nativeElement;
      if (board && boardScroll) {
        board.scrollLeft = boardScroll.left;
        board.querySelectorAll<HTMLElement>('.kanban-cards').forEach((column, index) => {
          column.scrollTop = boardScroll.columns[index] ?? 0;
        });
      } else if (!board) {
        window.scrollTo({ top: pageScroll, behavior: 'instant' });
      }
    }, { injector: this.injector });
  }

  private refreshList(): void {
    this.api.list().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: records => this.refreshRecords(records),
      error: () => {},
    });
  }

  private refreshRecords(records: Entry[]): void {
    const known = new Map(this.records().map(record => [record.tenderId, record]));
    this.records.set(records.map(record => {
      const previous = known.get(record.tenderId);
      return previous && previous.version > record.version ? previous : record;
    }));
  }

  private restoreView(): View {
    try {
      return localStorage.getItem(viewKey) === 'list' ? 'list' : 'kanban';
    } catch {
      return 'kanban';
    }
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set('');
    this.api.list().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: records => { this.records.set(records); this.loading.set(false); },
      error: error => {
        this.error.set(errorMessage(error, 'Não foi possível carregar a carteira.'));
        this.loading.set(false);
      },
    });
  }

  protected importLegacy(): void {
    this.importing.set(true);
    this.message.set('');
    from(this.importable()).pipe(
      mergeMap(item => this.api.follow(item.id).pipe(
        map(details => ({ entry: details.entry, missing: '', failed: '' })),
        catchError(error => {
          const missing = error instanceof HttpErrorResponse && [400, 404].includes(error.status);
          return of({ entry: null, missing: missing ? item.title : '', failed: missing ? '' : item.title });
        }),
      ), 3),
      toArray(), takeUntilDestroyed(this.destroyRef),
    ).subscribe(results => {
      const imported = results.flatMap(result => result.entry ? [result.entry] : []);
      const unavailable = results.flatMap(result => result.missing ? [result.missing] : []);
      const failed = results.flatMap(result => result.failed ? [result.failed] : []);
      this.records.update(records => [...imported, ...records]);
      this.message.set(imported.length ? `${imported.length} edital(is) na Triagem.` : '');
      this.error.set([
        unavailable.length ? 'Indisponíveis: ' + unavailable.join(', ') + '.' : '',
        failed.length ? 'Tente importar novamente: ' + failed.join(', ') + '.' : '',
      ].filter(Boolean).join(' '));
      this.importing.set(false);
    });
  }
}
