import { Injectable } from '@angular/core';
import { invoke as tauriInvoke, isTauri } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { PreviewBackend } from './preview-backend';

/**
 * The only door to the backend. Inside the desktop app every call is a real
 * Tauri command and every subscription a real Tauri event. In a plain browser
 * there is no backend: calls fail with a clear message so pages show their error
 * states — unless the page was opened with `?preview`, which wires an in-memory
 * sample backend for design review (never used by the desktop app).
 */
@Injectable({ providedIn: 'root' })
export class TauriService {
  readonly native = isTauri();
  readonly preview = !this.native && new URLSearchParams(location.search).has('preview');
  private readonly previewBackend = this.preview ? new PreviewBackend() : null;

  get available(): boolean { return this.native || this.preview; }

  async invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    if (this.native) return tauriInvoke<T>(cmd, args);
    if (this.previewBackend) return this.previewBackend.invoke<T>(cmd, args ?? {});
    throw new Error('ThaFlow Guard backend is not available in this window. Open the desktop app.');
  }

  async listen<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
    if (this.native) return listen<T>(event, (e) => handler(e.payload));
    if (this.previewBackend) return this.previewBackend.listen<T>(event, handler);
    return () => undefined;
  }
}
