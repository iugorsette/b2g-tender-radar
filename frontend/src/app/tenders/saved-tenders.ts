import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent } from 'rxjs';
import { Session } from '../shared/session';

interface SavedTender {
  id: string;
  title: string;
}

function isSavedTender(value: unknown): value is SavedTender {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Partial<SavedTender>;
  return typeof item.id === 'string' && item.id.length > 0 && typeof item.title === 'string';
}

@Injectable({ providedIn: 'root' })
export class SavedTenders {
  private readonly storageKey = inject(Session).operator() ? 'radar.savedTenders.operator' : 'radar.savedTenders.reader';
  private readonly entries = signal(this.restore());
  readonly items = this.entries.asReadonly();

  constructor() {
    fromEvent<StorageEvent>(window, 'storage').pipe(takeUntilDestroyed()).subscribe(event => {
      if (event.key === this.storageKey || event.key === null) this.entries.set(this.restore());
    });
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
}
