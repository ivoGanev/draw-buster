import { DatePipe } from '@angular/common';
import { Component, ElementRef, OnInit, effect, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Board } from '../../core/models';

const TILTS = [-1.5, 1, -0.5, 1.5, -1, 0.5];
const ACCENTS = ['var(--yellow)', 'var(--cyan)', 'var(--pink)', 'var(--green)', 'var(--blue)', 'var(--red)'];

@Component({
  selector: 'app-boards',
  imports: [RouterLink, DatePipe],
  templateUrl: './boards.html',
  styleUrl: './boards.scss',
})
export class BoardsPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);

  protected readonly boards = signal<Board[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly renamingId = signal<string | null>(null);
  protected readonly creating = signal(false);
  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');

  constructor() {
    effect(() => this.titleInput()?.nativeElement.select());
  }

  ngOnInit(): void {
    this.api.listBoards().subscribe({
      next: (b) => {
        this.boards.set(b);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Could not load your boards.');
        this.loading.set(false);
      },
    });
  }

  protected tilt(i: number): number {
    return TILTS[i % TILTS.length];
  }

  protected accent(i: number): string {
    return ACCENTS[i % ACCENTS.length];
  }

  protected create(): void {
    if (this.creating()) return;
    this.creating.set(true);
    this.api.createBoard('').subscribe({
      next: (b) => this.router.navigate(['/boards', b.id]),
      error: () => {
        this.creating.set(false);
        this.error.set('Could not create a board.');
      },
    });
  }

  protected startRename(board: Board, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.renamingId.set(board.id);
  }

  protected finishRename(board: Board, input: HTMLInputElement): void {
    if (this.renamingId() !== board.id) return;
    this.renamingId.set(null);
    const title = input.value.trim();
    if (!title || title === board.title) return;
    this.api.renameBoard(board.id, title).subscribe({
      next: (updated) => this.boards.update((list) => list.map((b) => (b.id === updated.id ? updated : b))),
      error: () => this.error.set('Could not rename the board.'),
    });
  }

  protected remove(board: Board, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    if (!confirm(`Delete "${board.title}"? This cannot be undone.`)) return;
    this.api.deleteBoard(board.id).subscribe({
      next: () => this.boards.update((list) => list.filter((b) => b.id !== board.id)),
      error: () => this.error.set('Could not delete the board.'),
    });
  }
}
