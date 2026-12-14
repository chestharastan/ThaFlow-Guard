import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { GuardApi } from '../core/guard-api.service';
import { ThemeService } from '../core/theme.service';
import { OcrHost } from '../features/ocr/ocr-host.service';
import { UiIcon } from '../shared/icon.component';

/** The slim top bar from ThaFlow OCR: protection chip and the theme button, top right. Full width on the OCR's wide pages. */
@Component({
  selector: 'app-header',
  imports: [RouterLink, UiIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'topbar', '[class.wide]': 'ocr.wide()' },
  template: `
    @if (api.status(); as s) {
      <a class="chip" [class.ok]="s.level === 'protected'" [class.warn]="s.level === 'attention' || s.level === 'paused'" [class.bad]="s.level === 'unprotected'" routerLink="/overview" [title]="s.detail">
        <ui-icon [name]="icon()" size="s" /> {{ s.headline }}
      </a>
    }
    <button class="btn icon themetog tip" type="button" [attr.data-tip]="theme.effective() === 'dark' ? 'Light mode' : 'Dark mode'" [attr.aria-label]="theme.effective() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'" (click)="theme.toggle()">
      <svg class="i ic-moon" aria-hidden="true"><use href="#i-moon"/></svg>
      <svg class="i ic-sun" aria-hidden="true"><use href="#i-sun"/></svg>
    </button>
  `,
})
export class AppHeader {
  readonly api = inject(GuardApi);
  readonly theme = inject(ThemeService);
  readonly ocr = inject(OcrHost);
  readonly icon = computed(() => {
    switch (this.api.status()?.level) {
      case 'protected': return 'shield';
      case 'attention': return 'shield-alert';
      case 'paused': return 'pause';
      default: return 'shield-off';
    }
  });
}
