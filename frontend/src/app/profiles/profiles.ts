import { CurrencyPipe, DatePipe } from '@angular/common';
import { afterNextRender, Component, DestroyRef, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ActionIcon } from '../shared/action-icon';
import { JoinPipe } from '../shared/join.pipe';
import { errorMessage, Profile, RadarApi, statusLabel, TenderAlert } from '../shared/radar-api';

function blank() {
  return { name: '', active: true, keywords: '', ufs: '', minValue: null as number | null, maxValue: null as number | null };
}

function terms(value: string): string[] {
  return value.split(',').map(item => item.trim()).filter(Boolean);
}

@Component({
  imports: [ActionIcon, CurrencyPipe, DatePipe, FormsModule, JoinPipe, RouterLink],
  templateUrl: './profiles.html',
})
export class Profiles {
  private readonly api = inject(RadarApi);
  private readonly destroy = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly profileName = viewChild<ElementRef<HTMLInputElement>>('profileName');
  private readonly newProfile = viewChild<ElementRef<HTMLButtonElement>>('newProfile');
  private profileRequest?: Subscription;
  private alertRequest?: Subscription;
  private stream?: EventSource;
  private reconnectTimer?: number;
  private editorTrigger?: HTMLButtonElement;
  readonly profiles = signal<Profile[]>([]);
  readonly alerts = signal<TenderAlert[]>([]);
  readonly editor = signal(false);
  readonly activePanel = signal<'alerts' | 'profiles'>('alerts');
  readonly selectedId = signal<string | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly profileError = signal('');
  readonly formError = signal('');
  readonly alertError = signal('');
  readonly connection = signal<'Conectando' | 'Ao vivo' | 'Reconectando'>('Conectando');
  readonly statusLabel = statusLabel;
  draft = blank();

  constructor() {
    this.loadProfiles();
    this.connectAlerts();
    this.destroy.onDestroy(() => {
      this.stream?.close();
      window.clearTimeout(this.reconnectTimer);
    });
    this.loadAlerts();
  }

  private connectAlerts(): void {
    const stream = this.api.alertStream();
    this.stream = stream;
    stream.onopen = () => {
      this.connection.set('Ao vivo');
      this.loadAlerts();
    };
    stream.onerror = () => {
      this.connection.set('Reconectando');
      if (stream.readyState === EventSource.CLOSED) {
        stream.close();
        this.loadAlerts();
        window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = window.setTimeout(() => this.connectAlerts(), 3000);
      }
    };
    stream.addEventListener('tender-alert', event => {
      this.mergeAlerts([JSON.parse((event as MessageEvent<string>).data) as TenderAlert]);
    });
  }

  edit(profile?: Profile, trigger?: HTMLButtonElement): void {
    const settings = profile?.settings;
    this.selectedId.set(profile?.id ?? null);
    this.draft = settings ? { ...settings, keywords: settings.keywords.join(', '), ufs: settings.ufs.join(', ') } : blank();
    this.formError.set('');
    this.editorTrigger = trigger;
    this.activePanel.set('profiles');
    this.editor.set(true);
    afterNextRender(() => this.profileName()?.nativeElement.focus(), { injector: this.injector });
  }

  closeEditor(): void {
    this.editor.set(false);
    this.selectedId.set(null);
    const trigger = this.editorTrigger;
    this.editorTrigger = undefined;
    afterNextRender(() => {
      if (trigger?.isConnected) trigger.focus();
      else this.newProfile()?.nativeElement.focus();
    }, { injector: this.injector });
  }

  save(): void {
    this.formError.set('');
    const { keywords, ufs, ...settings } = this.draft;
    if (!settings.name.trim()) {
      this.formError.set('Informe um nome para o perfil.');
      return;
    }
    this.saving.set(true);
    this.api.saveProfile({ ...settings, keywords: terms(keywords), ufs: terms(ufs) }, this.selectedId())
      .pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next: () => {
          this.saving.set(false);
          this.closeEditor();
          this.loadProfiles();
        },
        error: error => {
          this.saving.set(false);
          this.formError.set(errorMessage(error, 'Não foi possível salvar o perfil.'));
        },
      });
  }

  remove(profile: Profile): void {
    if (!window.confirm(`Excluir o perfil “${profile.settings.name}” e seus alertas?`)) return;
    this.profileError.set('');
    this.saving.set(true);
    this.api.deleteProfile(profile.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.saving.set(false);
        this.alerts.update(alerts => alerts.filter(alert => alert.profileId !== profile.id));
        this.loadProfiles();
      },
      error: error => {
        this.saving.set(false);
        this.profileError.set(errorMessage(error, 'Não foi possível excluir o perfil.'));
      },
    });
  }

  private loadProfiles(): void {
    this.profileRequest?.unsubscribe();
    this.loading.set(true);
    this.profileRequest = this.api.profiles().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: profiles => {
        this.profiles.set(profiles);
        this.profileError.set('');
        this.loading.set(false);
      },
      error: error => {
        this.loading.set(false);
        this.profileError.set(errorMessage(error, 'Não foi possível carregar os perfis.'));
      },
    });
  }

  private loadAlerts(): void {
    this.alertRequest?.unsubscribe();
    this.alertRequest = this.api.alerts().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: alerts => {
        this.alertError.set('');
        this.mergeAlerts(alerts);
      },
      error: error => this.alertError.set(errorMessage(error, 'Não foi possível carregar o histórico.')),
    });
  }

  private mergeAlerts(incoming: TenderAlert[]): void {
    this.alerts.update(current => {
      const alerts = new Map(current.map(alert => [alert.id, alert]));
      for (const alert of incoming) alerts.set(alert.id, alert);
      return [...alerts.values()].sort((a, b) =>
        Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id)).slice(0, 50);
    });
  }
}
