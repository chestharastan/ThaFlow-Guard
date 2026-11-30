import { Injectable, signal } from '@angular/core';

export interface ConfirmRequest {
  title: string;
  text: string;
  confirmLabel: string;
  danger?: boolean;
}

/** One modal for destructive actions, rendered by App; resolves with the user's choice. */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly pending = signal<ConfirmRequest | null>(null);
  private resolver: ((v: boolean) => void) | null = null;

  ask(req: ConfirmRequest): Promise<boolean> {
    this.pending.set(req);
    return new Promise((resolve) => { this.resolver = resolve; });
  }

  answer(v: boolean): void {
    this.pending.set(null);
    this.resolver?.(v);
    this.resolver = null;
  }
}
