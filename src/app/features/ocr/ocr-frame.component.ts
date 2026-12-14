import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, inject, viewChild } from '@angular/core';
import { OcrHost } from './ocr-host.service';

/**
 * The frame that shows the ThaOCR tools. App renders it once, on the first visit to an OCR page, and keeps it:
 * off an OCR page it is only hidden (still laid out, so a scan keeps running and nothing is measured at 0 px).
 */
@Component({
  selector: 'ocr-frame',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<iframe #frame class="toolframe" [class.ready]="ocr.ready()" [class.off]="!ocr.active()" title="OCR tools" [attr.aria-hidden]="ocr.active() ? null : 'true'" [attr.tabindex]="ocr.active() ? null : -1"></iframe>`,
})
export class OcrFrame implements AfterViewInit {
  readonly ocr = inject(OcrHost);
  private readonly frame = viewChild.required<ElementRef<HTMLIFrameElement>>('frame');

  ngAfterViewInit(): void {
    this.ocr.mount(this.frame().nativeElement);
  }
}
