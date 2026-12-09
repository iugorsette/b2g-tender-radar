import { DatePipe, KeyValuePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, map, of, switchMap } from 'rxjs';
import { ActionIcon } from '../shared/action-icon';
import { errorMessage } from '../shared/radar-api';
import { Details, eventTypes, FollowUp, Item, OfficialItem, outcomes, ParticipationApi, Stage, stages, Task, taskStatuses, Work } from './participation-api';
import { draftIssue } from './participation-draft';
import { actions, brasiliaOffset, dateInput, dateOutput, interrupted, needsReview, officialStatus } from './participation-work';

const suggested: Record<Stage, string[]> = {
  TRIAGE: ['Ler edital e anexos', 'Conferir requisitos técnicos e condições de entrega'],
  PREPARING: ['Pedir cotação', 'Conferir especificações', 'Separar documentos', 'Revisar a proposta'],
  SUBMITTED: ['Guardar comprovante', 'Conferir a sessão', 'Revisar instruções de acesso ao portal'],
  FOLLOWING: ['Responder convocação', 'Enviar documento solicitado', 'Consultar resultado'],
  CLOSED: ['Registrar pontos para o próximo pregão'],
};

const sections = [
  ['participation-checklist', 'Checklist'],
  ['participation-fields', 'Participação'],
  ['participation-items', 'Itens e lotes'],
  ['participation-events', 'Disputa'],
  ['participation-reference', 'Dados e histórico'],
] as const;

@Component({
  imports: [ActionIcon, DatePipe, FormsModule, KeyValuePipe, RouterLink],
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
  templateUrl: './participation-detail.html',
  styleUrl: './participations.css',
})
export class ParticipationDetail {
  private readonly api = inject(ParticipationApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly pageTitle = inject(Title);
  private readonly drawer = viewChild.required<ElementRef<HTMLDialogElement>>('drawer');
  private readonly destroyRef = inject(DestroyRef);
  private saveRequest: Promise<boolean> | null = null;
  protected readonly details = signal<Details | null>(null);
  protected readonly draft = signal<Work | null>(null);
  protected readonly loading = signal(true);
  protected readonly pending = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<{ message: string; conflict: boolean } | null>(null);
  protected readonly expanded = signal(false);
  protected readonly expandLabel = computed(() => this.expanded() ? 'Voltar ao painel lateral' : 'Expandir ficha');
  protected readonly editingTask = signal<string | null>(null);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly stages = stages;
  protected readonly stageOptions = Object.entries(stages) as [Stage, string][];
  protected readonly outcomes = outcomes;
  protected readonly taskStatuses = taskStatuses;
  protected readonly sections = sections;
  protected readonly eventTypes = eventTypes;
  protected readonly zone = brasiliaOffset;
  protected readonly catalogSearch = signal('');

  protected readonly official = computed(() => {
    const entry = this.details()?.entry;
    return entry ? { label: officialStatus(entry), interrupted: interrupted(entry), review: needsReview(entry) } : null;
  });
  protected readonly nextAction = computed(() => {
    const entry = this.details()?.entry;
    const work = this.draft();
    return entry && work ? actions({ ...entry, work }).at(0) : undefined;
  });
  protected readonly dirty = computed(() => this.draft() !== (this.details()?.entry.work ?? null));
  protected readonly issue = computed(() => {
    const work = this.draft();
    return work && this.dirty() ? draftIssue(work) : null;
  });
  protected readonly taskProgress = computed(() => {
    const tasks = this.draft()?.tasks ?? [];
    return {
      done: tasks.filter(task => task.status === 'DONE').length,
      total: tasks.filter(task => task.status !== 'DISMISSED').length,
    };
  });
  protected readonly form = computed(() => {
    const draft = this.draft();
    if (!draft) return null;
    const selected = new Set(draft.items.map(item => item.pncpNumber));
    const itemLabels = new Map(draft.items.map(item => [item.id, item.label]));
    const search = this.catalogSearch().trim().toLowerCase();
    return {
      ...draft,
      hasSubmittedItems: draft.items.some(item => item.submitted),
      sentInput: dateInput(draft.sentAt),
      sessionInput: dateInput(draft.sessionAt),
      tasks: draft.tasks.map(task => ({
        ...task,
        dueInput: dateInput(task.dueAt),
        itemLabel: task.itemId ? itemLabels.get(task.itemId) : undefined,
      })),
      events: draft.events.map(event => ({ ...event, dueInput: dateInput(event.dueAt) })),
      suggestions: suggested[draft.stage].filter(title => !draft.tasks.some(task => task.title === title)),
      catalog: (this.details()?.entry.official?.items ?? [])
        .filter(item => !selected.has(item.number) && (item.number.toString() + ' ' + item.description).toLowerCase().includes(search)),
    };
  });

  constructor() {
    afterNextRender(() => this.drawer().nativeElement.showModal());
    effect(onCleanup => {
      const draft = this.draft();
      if (!draft || !this.dirty() || this.issue() || this.saving() || this.pending() || this.saveError()) return;
      const timer = setTimeout(() => {
        if (this.draft() === draft) void this.saveDraft();
      }, 650);
      onCleanup(() => clearTimeout(timer));
    });
    this.route.paramMap.pipe(
      switchMap(params => {
        this.loading.set(true);
        this.error.set('');
        this.message.set('');
        this.saveError.set(null);
        this.expanded.set(false);
        this.editingTask.set(null);
        this.catalogSearch.set('');
        this.details.set(null);
        this.draft.set(null);
        return this.api.details(params.get('id')!).pipe(
          map(details => ({ details, error: '' })),
          catchError(error => of({ details: null, error: errorMessage(error, 'Não foi possível carregar a ficha.') })),
        );
      }),
      takeUntilDestroyed(),
    ).subscribe(result => {
      if (result.details) {
        this.apply(result.details);
        const requested = this.route.snapshot.queryParamMap.get('etapa');
        const stage = this.stageOptions.find(([key]) => key === requested)?.[0];
        if (stage && stage !== result.details.entry.work.stage) {
          this.change({ stage });
          afterNextRender(() => {
            const section = stage === 'CLOSED' && result.details?.entry.work.sentAt
              ? 'participation-items' : 'participation-fields';
            this.focusSection(section);
          }, { injector: this.injector });
        }
      }
      this.error.set(result.error);
      this.loading.set(false);
    });
  }

  protected close(event?: Event): void {
    event?.preventDefault();
    if (!this.pending()) void this.router.navigate(['/participations'], { replaceUrl: true });
  }

  async canLeave(): Promise<boolean> {
    if (this.pending()) return false;
    if (this.saveRequest) await this.saveRequest;
    while (this.dirty() && !this.issue() && !this.saveError()) {
      if (!await this.saveDraft()) break;
    }
    return !this.dirty() || window.confirm('Há alterações por salvar. Sair e descartá-las?');
  }

  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (this.dirty()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  protected focusSection(id: typeof sections[number][0]): void {
    const target = this.drawer().nativeElement.querySelector<HTMLElement>('#' + id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }

  protected change(patch: Partial<Work>): void {
    this.message.set('');
    this.error.set('');
    if (!this.saveError()?.conflict) this.saveError.set(null);
    this.draft.update(work => work ? { ...work, ...patch } : work);
  }

  protected date(field: 'sentAt' | 'sessionAt', value: string): void {
    this.change({ [field]: dateOutput(value) });
  }

  protected addItem(label: string, official?: OfficialItem): void {
    const work = this.draft();
    if (!work || !label.trim()) return;
    this.change({ items: [...work.items, {
      id: newId(), label: label.trim().slice(0, 300), pncpNumber: official?.number ?? null, submitted: false, outcome: null,
    }] });
  }

  protected changeItem(id: string, patch: Partial<Item>): void {
    const work = this.draft();
    if (work) this.change({ items: work.items.map(item => item.id === id ? { ...item, ...patch } : item) });
  }

  protected removeItem(id: string): void {
    const work = this.draft();
    if (!work) return;
    this.change({
      items: work.items.filter(item => item.id !== id),
      tasks: work.tasks.map(task => task.itemId === id ? { ...task, itemId: null } : task),
    });
  }

  protected addTask(title: string): void {
    const work = this.draft();
    if (!work || !title.trim()) return;
    this.change({ tasks: [...work.tasks, {
      id: newId(), title: title.trim(), status: 'OPEN', dueAt: null, itemId: null, note: null, link: null,
    }] });
  }

  protected changeTask(id: string, patch: Partial<Task>): void {
    const work = this.draft();
    if (work) this.change({ tasks: work.tasks.map(task => task.id === id ? { ...task, ...patch } : task) });
  }

  protected taskDue(id: string, value: string): void {
    this.changeTask(id, { dueAt: dateOutput(value) });
  }

  protected reopenTask(id: string): void {
    this.changeTask(id, { status: 'OPEN' });
    afterNextRender(() => this.drawer().nativeElement.querySelector<HTMLInputElement>(`#task-${id}`)?.focus(),
      { injector: this.injector });
  }

  protected addEvent(): void {
    const work = this.draft();
    if (!work) return;
    const id = newId();
    this.change({ events: [...work.events, {
      id, title: '', type: 'REQUEST', dueAt: null, resolved: false, note: null, link: null,
    }] });
    afterNextRender(() => {
      const title = this.drawer().nativeElement.querySelector<HTMLInputElement>(`#event-${id}`);
      const editor = title?.closest('details');
      if (editor) editor.open = true;
      title?.focus();
    }, { injector: this.injector });
  }

  protected changeEvent(id: string, patch: Partial<FollowUp>): void {
    const work = this.draft();
    if (work) this.change({ events: work.events.map(event => event.id === id ? { ...event, ...patch } : event) });
  }

  protected eventDue(id: string, value: string): void {
    this.changeEvent(id, { dueAt: dateOutput(value) });
  }

  protected removeEvent(id: string): void {
    const work = this.draft();
    if (work) this.change({ events: work.events.filter(event => event.id !== id) });
  }

  protected retrySave(): void {
    this.saveError.set(null);
    void this.saveDraft();
  }

  protected review(): void {
    const entry = this.details()?.entry;
    if (entry && !this.dirty() && !this.saveError()) {
      this.submit(this.api.review(entry), 'Mudanças marcadas como revisadas.');
    }
  }

  protected loadLatest(): void {
    const current = this.details();
    if (current && (!this.dirty() || window.confirm('Descartar suas alterações e carregar a versão atual?'))) {
      this.submit(this.api.details(current.entry.tenderId), 'Versão atual carregada.');
    }
  }

  private saveDraft(): Promise<boolean> {
    if (this.saveRequest) return this.saveRequest;
    const entry = this.details()?.entry;
    const draft = this.draft();
    if (!entry || !draft || !this.dirty() || this.issue() || this.pending() || this.saveError()) {
      return Promise.resolve(false);
    }
    this.saving.set(true);
    this.saveRequest = firstValueFrom(this.api.save(entry, draft).pipe(takeUntilDestroyed(this.destroyRef)))
      .then(details => {
        this.apply(details, this.draft() === draft);
        return true;
      })
      .catch(error => {
        if (!this.destroyRef.destroyed && !this.recordConflict(error)) {
          this.saveError.set({ message: errorMessage(error, 'Não foi possível salvar as alterações.'), conflict: false });
        }
        return false;
      })
      .finally(() => {
        this.saveRequest = null;
        this.saving.set(false);
      });
    return this.saveRequest;
  }

  private recordConflict(error: unknown): boolean {
    if (!(error instanceof HttpErrorResponse) || error.status !== 409) return false;
    this.saveError.set({ message: 'Há uma versão mais recente desta ficha. Carregue a versão atual para continuar.', conflict: true });
    return true;
  }

  private submit(request: ReturnType<ParticipationApi['details']>, message: string): void {
    this.pending.set(true);
    this.error.set('');
    this.message.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: details => {
        this.apply(details);
        this.saveError.set(null);
        this.message.set(message);
        this.pending.set(false);
      },
      error: error => {
        if (!this.recordConflict(error)) this.error.set(errorMessage(error, 'Não foi possível atualizar a ficha.'));
        this.pending.set(false);
      },
    });
  }

  private apply(details: Details, replaceDraft = true): void {
    this.details.set(details);
    if (replaceDraft) this.draft.set(details.entry.work);
    this.pageTitle.setTitle(`${details.entry.title} · Radar de Editais`);
  }
}

function newId(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
