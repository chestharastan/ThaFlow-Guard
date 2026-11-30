import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Page title block: the `.head` pattern from ThaFlow OCR (title, one-line subtitle, tools on the right). */
@Component({
  selector: 'page-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      <div class="grow">
        <h1>{{ title() }}</h1>
        @if (subtitle()) { <p>{{ subtitle() }}</p> }
      </div>
      <div class="tools"><ng-content /></div>
    </div>`,
})
export class PageHeader {
  readonly title = input.required<string>();
  readonly subtitle = input<string>('');
}
