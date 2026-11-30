import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { Counters } from '../../core/models';
import { DecimalPipe } from '@angular/common';
import { UiIcon } from '../../shared/icon.component';

/** The counters, as the same small fact tiles ThaFlow OCR uses for device facts. */
@Component({
  selector: 'security-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (counters(); as c) {
      <div class="facts">
        <div class="fact"><div class="fact-i cream"><ui-icon name="chats" size="s" /></div><div><b>{{ c.monitoredChats }}</b><span class="small">Monitored chats</span></div></div>
        <div class="fact"><div class="fact-i"><ui-icon name="message" size="s" /></div><div><b>{{ c.messagesInspected | number }}</b><span class="small">Messages inspected</span></div></div>
        <div class="fact"><div class="fact-i"><ui-icon name="file-search" size="s" /></div><div><b>{{ c.filesScanned | number }}</b><span class="small">Files scanned</span></div></div>
        <div class="fact"><div class="fact-i"><ui-icon name="link" size="s" /></div><div><b>{{ c.urlsChecked | number }}</b><span class="small">Links checked</span></div></div>
        <div class="fact"><div class="fact-i" [class.warn]="c.suspiciousEvents > 0"><ui-icon name="alert" size="s" /></div><div><b>{{ c.suspiciousEvents | number }}</b><span class="small">Suspicious events</span></div></div>
        <div class="fact"><div class="fact-i" [class.bad]="c.confirmedThreats > 0"><ui-icon name="bug" size="s" /></div><div><b>{{ c.confirmedThreats | number }}</b><span class="small">Confirmed threats</span></div></div>
        <div class="fact"><div class="fact-i"><ui-icon name="box" size="s" /></div><div><b>{{ c.quarantined | number }}</b><span class="small">In quarantine</span></div></div>
        <div class="fact"><div class="fact-i" [class.warn]="c.openAlerts > 0"><ui-icon name="bell" size="s" /></div><div><b>{{ c.openAlerts | number }}</b><span class="small">Open alerts</span></div></div>
      </div>
    }
  `,
  imports: [UiIcon, DecimalPipe],
})
export class SecuritySummary {
  readonly counters = input.required<Counters | null>();
}
