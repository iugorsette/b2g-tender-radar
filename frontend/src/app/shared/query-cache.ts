import { defer, finalize, Observable, of, shareReplay, tap } from 'rxjs';

const cacheDurationMs = 20_000;
const maxCachedQueries = 32;

type CachedQuery<T> = { response: Observable<T> } | { value: T; expiresAt: number };

export class QueryCache<T> {
  private readonly entries = new Map<string, CachedQuery<T>>();

  get(key: string, fetch: () => Observable<T>, refresh = false): Observable<T> {
    return defer(() => {
      const cached = this.entries.get(key);
      if (!refresh && cached) {
        if ('response' in cached) return cached.response;
        if (cached.expiresAt > Date.now()) return of(cached.value);
      }

      const pending: CachedQuery<T> = {
        response: fetch().pipe(
          tap(value => {
            // Uma resposta anterior à invalidação fica disponível apenas para seus assinantes atuais.
            if (this.entries.get(key) === pending) {
              this.entries.set(key, { value, expiresAt: Date.now() + cacheDurationMs });
            }
          }),
          finalize(() => {
            if (this.entries.get(key) === pending) {
              this.entries.delete(key);
            }
          }),
          shareReplay({ bufferSize: 1, refCount: true }),
        ),
      };

      this.entries.delete(key);
      this.entries.set(key, pending);
      if (this.entries.size > maxCachedQueries) {
        const oldest = this.entries.keys().next();
        if (!oldest.done) this.entries.delete(oldest.value);
      }
      return pending.response;
    });
  }

  invalidateAfter<Result>(mutation: Observable<Result>): Observable<Result> {
    const invalidate = () => this.entries.clear();
    return mutation.pipe(tap({ next: invalidate, error: invalidate, unsubscribe: invalidate }));
  }
}
