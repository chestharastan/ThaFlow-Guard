import { ChangeDetectionStrategy, Component } from '@angular/core';
import type { ResolveFn } from '@angular/router';

const TITLES: Record<string, string> = {
  home: 'OCR', pdf: 'PDF', scan: 'Scan', select: 'Select', process: 'Processing', review: 'Review',
  documents: 'Documents', settings: 'OCR Settings', help: 'OCR Help',
};

export const ocrTitle: ResolveFn<string> = (route) => (TITLES[route.url[0]?.path ?? 'scan'] ?? 'OCR') + ' · ThaFlow';

/**
 * Every `/ocr/…` address routes here. The page itself is empty: the OCR tools live in the frame that App keeps
 * next to the router outlet (see OcrFrame and OcrHost), so they are not rebuilt on every visit.
 */
@Component({
  selector: 'ocr-route-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
})
export class OcrRoutePage {}
