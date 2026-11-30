import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AsyncState, errorText } from '../../core/async-state';
import { GuardApi } from '../../core/guard-api.service';
import type { Chat, ChatKind, ChatPolicy } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { UiIcon } from '../../shared/icon.component';
import { PageHeader } from '../../shared/page-header.component';
import { UiEmpty, UiError, UiLoading } from '../../shared/states.component';
import { ChatList } from './chat-list.component';

type Filter = 'all' | 'monitor' | 'ignore' | 'hide';

@Component({
  selector: 'chat-management-page',
  imports: [FormsModule, RouterLink, UiIcon, PageHeader, ChatList, UiEmpty, UiError, UiLoading],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-management.page.html',
})
export class ChatManagementPage implements OnInit {
  readonly api = inject(GuardApi);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);

  readonly chats = new AsyncState<Chat[]>();
  readonly filter = signal<Filter>('all');
  readonly kind = signal<ChatKind | 'all'>('all');
  readonly query = signal('');
  readonly selected = signal<Set<number>>(new Set());
  readonly busyIds = signal<Set<number>>(new Set());
  readonly syncing = signal(false);

  readonly connected = computed(() => this.api.telegram()?.state === 'connected');

  readonly visible = computed(() => {
    const all = this.chats.data() ?? [];
    const q = this.query().trim().toLowerCase();
    const f = this.filter();
    const k = this.kind();
    return all.filter((c) =>
      (f === 'all' ? c.policy !== 'hide' : c.policy === f) &&
      (k === 'all' || c.kind === k) &&
      (!q || c.title.toLowerCase().includes(q) || (c.username ?? '').toLowerCase().includes(q)),
    );
  });
  readonly hidden = computed(() => (this.chats.data() ?? []).filter((c) => c.policy === 'hide'));
  readonly counts = computed(() => {
    const all = this.chats.data() ?? [];
    return { all: all.filter((c) => c.policy !== 'hide').length, monitor: all.filter((c) => c.policy === 'monitor').length, ignore: all.filter((c) => c.policy === 'ignore').length, hide: all.filter((c) => c.policy === 'hide').length };
  });
  readonly allSelected = computed(() => this.visible().length > 0 && this.visible().every((c) => this.selected().has(c.id)));
  readonly someSelected = computed(() => !this.allSelected() && this.visible().some((c) => this.selected().has(c.id)));

  constructor() {
    // The backend pushes the chat list whenever a sync or a policy change happens.
    effect(() => {
      const pushed = this.api.chats();
      if (pushed) this.chats.data.set(pushed);
    });
  }

  ngOnInit(): void {
    const f = this.route.snapshot.queryParamMap.get('filter') as Filter | null;
    if (f && ['all', 'monitor', 'ignore', 'hide'].includes(f)) this.filter.set(f);
    this.load();
  }

  load(): void { this.chats.run(() => this.api.listChats(true), { keep: true }); }

  setFilter(f: Filter): void { this.filter.set(f); this.selected.set(new Set()); }
  setKind(k: string): void { this.kind.set(k as ChatKind | 'all'); }

  toggle(id: number): void {
    this.selected.update((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }
  toggleAll(): void {
    if (this.allSelected()) this.selected.set(new Set());
    else this.selected.set(new Set(this.visible().map((c) => c.id)));
  }
  clearSelection(): void { this.selected.set(new Set()); }

  async setPolicy(ids: number[], policy: ChatPolicy): Promise<void> {
    if (!ids.length) return;
    this.busyIds.update((s) => new Set([...s, ...ids]));
    try {
      const chats = await this.api.setChatPolicy(ids, policy);
      this.chats.data.set(chats);
      this.selected.set(new Set());
      this.toast.show(`${ids.length} chat${ids.length === 1 ? '' : 's'} set to ${policy === 'monitor' ? 'Monitor' : policy === 'ignore' ? 'Ignore' : 'Hidden'}`);
      this.api.refreshStatus();
    } catch (e) { this.toast.show(errorText(e)); }
    finally { this.busyIds.update((s) => { const n = new Set(s); ids.forEach((i) => n.delete(i)); return n; }); }
  }

  async sync(): Promise<void> {
    this.syncing.set(true);
    try { this.chats.data.set(await this.api.telegramSyncChats()); this.toast.show('Chat list synchronised'); }
    catch (e) { this.toast.show(errorText(e)); } finally { this.syncing.set(false); }
  }
}
