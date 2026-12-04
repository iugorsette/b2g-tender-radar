import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { firstValueFrom, tap } from 'rxjs';

export const requireSession: HttpInterceptorFn = (request, next) => next(request).pipe(tap({
  error: error => {
    if (request.url.startsWith('/api/v1/') && error instanceof HttpErrorResponse && error.status === 401) {
      window.location.replace('/login');
    }
  },
}));

export const requireOperator: CanActivateFn = () =>
  inject(Session).operator() || inject(Router).createUrlTree(['/tenders']);

@Injectable({ providedIn: 'root' })
export class Session {
  private readonly http = inject(HttpClient);
  private readonly current = signal<{ operator: boolean } | null>(null);
  readonly access = this.current.asReadonly();

  operator(): boolean {
    return this.current()?.operator ?? false;
  }

  async initialize(): Promise<void> {
    try {
      this.current.set(await firstValueFrom(this.http.get<{ operator: boolean }>('/api/v1/session')));
    } catch {
      // The interceptor handles an expired session. The page can report other API errors.
    }
  }

  logout() {
    return this.http.post<void>('/api/v1/session/logout', null);
  }
}
