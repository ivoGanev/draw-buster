import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, firstValueFrom, of, tap } from 'rxjs';
import { ApiService } from './api.service';
import { User } from './models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly user = signal<User | null>(null);

  load(): Promise<unknown> {
    return firstValueFrom(
      this.api.me().pipe(
        tap((u) => this.user.set(u)),
        catchError(() => of(null)),
      ),
    );
  }

  login(email: string, password: string): Observable<User> {
    return this.api.login(email, password).pipe(tap((u) => this.user.set(u)));
  }

  register(email: string, password: string): Observable<User> {
    return this.api.register(email, password).pipe(tap((u) => this.user.set(u)));
  }

  logout(): void {
    this.api.logout().subscribe({ complete: () => this.signedOut() });
  }

  signedOut(): void {
    this.user.set(null);
    this.router.navigate(['/login']);
  }
}
