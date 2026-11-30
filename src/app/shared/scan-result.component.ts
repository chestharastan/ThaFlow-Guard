import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { EventDetail } from '../core/models';
import { AlertDetails } from './alert-details.component';

/** A manual scan's outcome: the shared security detail view inside a card. */
@Component({
  selector: 'scan-result',
  imports: [AlertDetails],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="card pad">
      <alert-details [detail]="detail()" [closable]="true" (close)="close.emit()" (changed)="changed.emit($event)" />
    </div>
  `,
})
export class ScanResult {
  readonly detail = input.required<EventDetail | null>();
  readonly close = output<void>();
  readonly changed = output<EventDetail>();
}
