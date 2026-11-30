import { booleanAttribute, ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { UiIcon } from './icon.component';

/** Empty, loading and error states, consistent across every page (ThaFlow OCR `.empty` pattern). */
@Component({
  selector: 'ui-empty',
  imports: [UiIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty" [class.sm]="compact()">
      <div class="ico"><ui-icon [name]="icon()" size="l" /></div>
      <b>{{ title() }}</b>
      @if (text()) { <span>{{ text() }}</span> }
      <ng-content />
    </div>`,
})
export class UiEmpty {
  readonly icon = input('folder');
  readonly title = input.required<string>();
  readonly text = input<string>('');
  readonly compact = input(false, { transform: booleanAttribute });
}

@Component({
  selector: 'ui-loading',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="skel" [style.padding]="pad()" role="status" aria-live="polite">
      <span class="sr">Loading</span>
      @for (r of rows(); track $index) { <i></i> }
    </div>`,
})
export class UiLoading {
  readonly rows = input<number[]>([1, 2, 3]);
  readonly pad = input('16px 18px');
}

@Component({
  selector: 'ui-error',
  imports: [UiIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty bad" [class.sm]="compact()" role="alert">
      <div class="ico"><ui-icon name="alert" size="l" /></div>
      <b>{{ title() }}</b>
      <span class="break">{{ message() }}</span>
      @if (retryable()) {
        <button class="btn sm" type="button" (click)="retry.emit()"><ui-icon name="refresh" size="s" /> Try again</button>
      }
    </div>`,
})
export class UiError {
  readonly title = input('Something went wrong');
  readonly message = input<string>('');
  readonly compact = input(false, { transform: booleanAttribute });
  readonly retryable = input(true, { transform: booleanAttribute });
  readonly retry = output<void>();
}
