import { Component, input } from '@angular/core';

type Icon = 'close' | 'expand' | 'collapse' | 'edit' | 'chevron-up' | 'chevron-left' | 'chevron-right' | 'plus';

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
    }
  `,
})
export class ActionIcon {
  readonly name = input.required<Icon>({ alias: 'radarIcon' });
}
