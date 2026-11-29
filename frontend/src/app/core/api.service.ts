import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Board, BoardWithElements, DrawElement, User } from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  me(): Observable<User> {
    return this.http.get<User>('/api/auth/me');
  }

  login(email: string, password: string): Observable<User> {
    return this.http.post<User>('/api/auth/login', { email, password });
  }

  register(email: string, password: string): Observable<User> {
    return this.http.post<User>('/api/auth/register', { email, password });
  }

  logout(): Observable<void> {
    return this.http.post<void>('/api/auth/logout', {});
  }

  listBoards(): Observable<Board[]> {
    return this.http.get<Board[]>('/api/boards');
  }

  createBoard(title: string): Observable<Board> {
    return this.http.post<Board>('/api/boards', { title });
  }

  getBoard(id: string): Observable<BoardWithElements> {
    return this.http.get<BoardWithElements>(`/api/boards/${id}`);
  }

  renameBoard(id: string, title: string): Observable<Board> {
    return this.http.patch<Board>(`/api/boards/${id}`, { title });
  }

  deleteBoard(id: string): Observable<void> {
    return this.http.delete<void>(`/api/boards/${id}`);
  }

  saveElements(boardId: string, upsert: DrawElement[], del: string[]): Observable<void> {
    return this.http.put<void>(`/api/boards/${boardId}/elements`, { upsert, delete: del });
  }
}
