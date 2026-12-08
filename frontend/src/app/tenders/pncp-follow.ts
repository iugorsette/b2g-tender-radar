import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class PncpFollow {
  readonly correlationId = signal<string | null>(null);
}
