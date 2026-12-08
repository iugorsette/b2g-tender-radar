import { computed, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent } from 'rxjs';
import { Tender } from '../shared/radar-api';
import { Session } from '../shared/session';

interface SavedTender {
  id: string;
  title: string;
  subtitle: string;
  uf: string;
}

function isSavedTender(value: unknown): value is SavedTender {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Partial<SavedTender>;
  return typeof item.id === 'string' && item.id.length > 0
    && typeof item.title === 'string' && typeof item.subtitle === 'string' && typeof item.uf === 'string';
}

@Injectable({ providedIn: 'root' })
export class SavedTenders {
  private readonly storageKey = inject(Session).operator() ? 'radar.savedTenders.operator' : 'radar.savedTenders.reader';
  private readonly entries = signal(this.restore());
  readonly items = this.entries.asReadonly();
  readonly ids = computed(() => new Set(this.items().map(item => item.id)));

  constructor() {
    fromEvent<StorageEvent>(window, 'storage').pipe(takeUntilDestroyed()).subscribe(event => {
      if (event.key === this.storageKey || event.key === null) this.entries.set(this.restore());
    });
  }

  save(tender: Tender): boolean {
    const items = this.restore();
    if (items.some(item => item.id === tender.id)) {
      this.entries.set(items);
      return true;
    }
    const { title, publisher, modality, uf } = tender.snapshot;
    return this.store([{ id: tender.id, title, subtitle: publisher || modality, uf }, ...items]);
  }

  remove(id: string): boolean {
    return this.store(this.restore().filter(item => item.id !== id));
  }

  private restore(): SavedTender[] {
    try {
      const items: unknown = JSON.parse(localStorage.getItem(this.storageKey) ?? '[]');
      if (Array.isArray(items)) {
        return [...new Map(items.filter(isSavedTender).map(item => [item.id, item])).values()];
      }
    } catch {
      return [];
    }
    return [];
  }

  private store(items: SavedTender[]): boolean {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(items));
      this.entries.set(items);
      return true;
    } catch {
      return false;
    }
  }
}
