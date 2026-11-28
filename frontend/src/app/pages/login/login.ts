import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';

type Mode = 'login' | 'register';

@Component({
  selector: 'app-login',
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly mode = signal<Mode>('login');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected setMode(mode: Mode): void {
    this.mode.set(mode);
    this.error.set('');
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const call =
      this.mode() === 'login'
        ? this.auth.login(this.email(), this.password())
        : this.auth.register(this.email(), this.password());
    call.subscribe({
      next: () => this.router.navigate(['/boards']),
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(
          err instanceof HttpErrorResponse && err.error?.error
            ? err.error.error
            : 'Something went wrong. Try again!',
        );
      },
    });
  }
}
