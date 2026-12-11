import { Component, input } from '@angular/core';

type Icon = 'close' | 'expand' | 'collapse' | 'edit' | 'chevron-up' | 'chevron-left' | 'chevron-right' | 'plus'
  | 'search' | 'filter' | 'eraser' | 'check';

@Component({
  selector: 'svg[radarIcon]',
  host: {
    'aria-hidden': 'true',
    'focusable': 'false',
    '[attr.viewBox]': "'0 0 24 24'",
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.7',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  },
  template: `
    @switch (name()) {
      @case ('close') { <svg:path d="m6 6 12 12M18 6 6 18"/> }
      @case ('expand') { <svg:path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/> }
      @case ('collapse') { <svg:path d="M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5"/> }
      @case ('edit') { <svg:path d="m14 6 4 4M4 20l1-5L16 4a2.8 2.8 0 0 1 4 4L9 19l-5 1Z"/> }
      @case ('chevron-up') { <svg:path d="m6 15 6-6 6 6"/> }
      @case ('chevron-left') { <svg:path d="m15 6-6 6 6 6"/> }
      @case ('chevron-right') { <svg:path d="m9 6 6 6-6 6"/> }
      @case ('plus') { <svg:path d="M12 5v14M5 12h14"/> }
      @case ('search') { <svg:circle cx="10.5" cy="10.5" r="5.75"/><svg:path d="m15 15 4.5 4.5"/> }
      @case ('filter') { <svg:path d="M3 5h18l-7 8v5l-4 2v-7L3 5Z"/> }
      @case ('eraser') { <svg:path d="m4 14 9-9a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-7 7H8l-4-4a1 1 0 0 1 0-1Zm4-4 8 8m-3 1h8"/> }
      @case ('check') { <svg:path d="m5 12 4 4L19 6"/> }
    }
  `,
})
export class ActionIcon {
  readonly name = input.required<Icon>({ alias: 'radarIcon' });
}
