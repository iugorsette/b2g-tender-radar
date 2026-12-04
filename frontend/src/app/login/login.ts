import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Session } from '../shared/session';

@Component({
  selector: 'app-login',
  imports: [FormsModule],
  templateUrl: './login.html',
})
export class Login {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  readonly submitting = signal(false);
  readonly error = signal('');
  private readonly untilDestroyed = takeUntilDestroyed();
  username = '';
  password = '';

  submit(): void {
    const username = this.username.trim();
    if (this.submitting() || !username || !this.password) return;
    this.submitting.set(true);
    this.error.set('');
    this.session.login(username, this.password).pipe(this.untilDestroyed).subscribe({
      next: () => void this.router.navigateByUrl('/tenders', { replaceUrl: true }),
      error: error => {
        this.submitting.set(false);
        this.error.set(error instanceof HttpErrorResponse && error.status === 401
          ? 'Usuário ou senha inválidos.' : 'Não foi possível entrar. Tente novamente.');
      },
    });
  }
}
