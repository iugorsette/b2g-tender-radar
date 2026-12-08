import { HttpClient, HttpErrorResponse, HttpInterceptorFn, HttpParams } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { firstValueFrom, switchMap, tap } from 'rxjs';

const sessionUrl = '/api/v1/session';
const loginUrl = sessionUrl + '/login';

export const requireSession: HttpInterceptorFn = (request, next) => next(request).pipe(tap({
  error: error => {
    if (request.url.startsWith('/api/v1/') && request.url !== loginUrl && window.location.pathname !== '/login'
      && error instanceof HttpErrorResponse && error.status === 401) {
      window.location.replace('/login');
    }
  },
}));

export const requireOperator: CanActivateFn = () =>
  inject(Session).operator() || inject(Router).createUrlTree(['/tenders']);

export const requireAuthenticated: CanActivateFn = () =>
  inject(Session).access() !== null || inject(Router).createUrlTree(['/login']);

export const requireGuest: CanActivateFn = () =>
  !inject(Session).access() || inject(Router).createUrlTree(['/tenders']);

@Injectable({ providedIn: 'root' })
export class Session {
  private readonly http = inject(HttpClient);
  private readonly current = signal<{ operator: boolean } | null>(null);
  readonly access = this.current.asReadonly();
  readonly operator = computed(() => this.current()?.operator ?? false);

  async initialize(): Promise<void> {
    try {
      await firstValueFrom(this.load());
    } catch {
      // The interceptor handles an expired session. The page can report other API errors.
    }
  }

  login(username: string, password: string) {
    const credentials = new HttpParams().set('username', username).set('password', password);
    return this.http.get<void>(sessionUrl + '/csrf').pipe(
      switchMap(() => this.http.post<void>(loginUrl, credentials)),
      switchMap(() => this.load()),
    );
  }

  logout() {
    return this.http.post<void>(sessionUrl + '/logout', null);
  }

  private load() {
    return this.http.get<{ operator: boolean }>(sessionUrl).pipe(tap(current => this.current.set(current)));
  }
}
