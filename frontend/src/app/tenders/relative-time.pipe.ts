import { Pipe, PipeTransform } from '@angular/core';
import { formatUpdatedAgo } from './tender-update-time';

@Pipe({ name: 'relativeTime' })
export class RelativeTimePipe implements PipeTransform {
  transform(timestamp: string, now: number): string {
    return formatUpdatedAgo(timestamp, now);
  }
}
