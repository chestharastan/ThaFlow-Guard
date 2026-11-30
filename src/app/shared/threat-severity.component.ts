import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { SEVERITY_LABEL, Severity, severityTone } from '../core/models';

/** Verdict badge. Green: clean · Yellow: suspicious · Red: malicious · Grey: unknown / unscanned. */
@Component({
  selector: 'threat-severity',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:inline-flex' },
  template: `<span class="badge" [class]="'badge ' + tone()" [class.live]="live()"><span class="dot"></span>{{ label() }}</span>`,
})
export class ThreatSeverity {
  readonly severity = input.required<Severity | null | undefined>();
  readonly live = input(false);
  readonly text = input<string | null>(null);
  readonly tone = computed(() => severityTone(this.severity()));
  readonly label = computed(() => this.text() ?? SEVERITY_LABEL[this.severity() ?? 'unknown']);
}
