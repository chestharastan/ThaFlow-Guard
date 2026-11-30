import { signal } from '@angular/core';

/** Loading / error / data triple for a page or panel, as signals. */
export class AsyncState<T> {
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly data = signal<T | null>(null);
  readonly loaded = signal(false);

  async run(work: () => Promise<T>, opts: { keep?: boolean } = {}): Promise<T | null> {
    this.loading.set(true);
    this.error.set(null);
    if (!opts.keep) this.data.set(null);
    try {
      const v = await work();
      this.data.set(v);
      this.loaded.set(true);
      return v;
    } catch (e) {
      this.error.set(errorText(e));
      return null;
    } finally {
      this.loading.set(false);
    }
  }
}

export function errorText(e: unknown): string {
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string') {
    return (e as { message: string }).message;
  }
  try { return JSON.stringify(e); } catch { return 'Something went wrong.'; }
}
