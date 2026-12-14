import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AsyncState } from '../../core/async-state';
import { GuardApi } from '../../core/guard-api.service';
import { isPlainText, type EventDetail, type EventSource, type SecurityEvent, type Severity } from '../../core/models';
import { AlertDetails } from '../../shared/alert-details.component';
import { UiIcon } from '../../shared/icon.component';
import { LiveActivityFeed } from '../../shared/live-activity-feed.component';
import { PageHeader } from '../../shared/page-header.component';
import { UiEmpty, UiError, UiLoading } from '../../shared/states.component';

type SevFilter = 'all' | Severity;

/** Rows shown at most. More are loaded, because plain text messages are filtered out afterwards. */
const SHOWN = 300;
const LOADED = 1000;

@Component({
  selector: 'live-activity-page',
  imports: [FormsModule, UiIcon, PageHeader, LiveActivityFeed, AlertDetails, UiEmpty, UiError, UiLoading],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './live-activity.page.html',
})
export class LiveActivityPage implements OnInit {
  readonly api = inject(GuardApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly events = new AsyncState<SecurityEvent[]>();
  readonly detail = new AsyncState<EventDetail>();
  readonly selectedId = signal<string | null>(null);
  readonly liveId = signal<string | null>(null);
  readonly severity = signal<SevFilter>('all');
  readonly source = signal<EventSource | 'all'>('all');
  readonly query = signal('');
  readonly paused = signal(false);
  readonly queued = signal(0);
  /** Plain text messages (nothing to scan, nothing found) stay out of the list until asked for. */
  readonly showText = signal(false);
  readonly hiddenText = computed(() => (this.events.data() ?? []).filter(isPlainText).length);
  readonly visible = computed(() => {
    const all = this.events.data() ?? [];
    return (this.showText() ? all : all.filter((e) => !isPlainText(e))).slice(0, SHOWN);
  });

  readonly monitoring = computed(() => this.api.status()?.monitoring.active ?? false);
  readonly connected = computed(() => this.api.telegram()?.state === 'connected');
  readonly sevOptions: { v: SevFilter; label: string }[] = [
    { v: 'all', label: 'All' }, { v: 'clean', label: 'No threats' }, { v: 'suspicious', label: 'Suspicious' },
    { v: 'malicious', label: 'Malicious' }, { v: 'unknown', label: 'Unknown' },
  ];

  private debounce: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(() => {
      const live = this.api.liveEvent();
      if (!live) return;
      if (this.paused()) { this.queued.update((n) => n + 1); return; }
      this.insert(live.event);
    });
  }

  ngOnInit(): void {
    const id = this.route.snapshot.queryParamMap.get('event');
    if (id) this.select(id);
    this.load();
  }

  load(): void {
    const sev = this.severity();
    const src = this.source();
    this.events.run(() => this.api.listEvents({
      severity: sev === 'all' ? null : sev,
      source: src === 'all' ? null : src,
      query: this.query() || null,
      limit: LOADED,
    }));
  }

  setSeverity(v: SevFilter): void { this.severity.set(v); this.load(); }
  setSource(v: string): void { this.source.set(v as EventSource | 'all'); this.load(); }
  onQuery(v: string): void {
    this.query.set(v);
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.load(), 250);
  }

  togglePause(): void {
    this.paused.update((p) => !p);
    if (!this.paused() && this.queued() > 0) { this.queued.set(0); this.load(); }
  }

  open(e: SecurityEvent): void { this.select(e.id); }

  select(id: string): void {
    this.selectedId.set(id);
    this.router.navigate([], { queryParams: { event: id }, replaceUrl: true });
    this.detail.run(() => this.api.getEventDetail(id));
  }

  closeDetail(): void {
    this.selectedId.set(null);
    this.detail.data.set(null);
    this.router.navigate([], { queryParams: {}, replaceUrl: true });
  }

  onDetailChanged(d: EventDetail): void {
    this.detail.data.set(d);
    this.events.data.update((list) => (list ?? []).map((e) => (e.id === d.id ? { ...e, quarantineId: d.quarantineId } : e)));
  }

  private insert(e: SecurityEvent): void {
    if (this.severity() !== 'all' && e.severity !== this.severity()) return;
    if (this.source() !== 'all' && e.source !== this.source()) return;
    const cur = this.events.data() ?? [];
    if (cur.some((x) => x.id === e.id)) return;
    this.events.data.set([e, ...cur].slice(0, LOADED));
    this.liveId.set(e.id);
  }
}
