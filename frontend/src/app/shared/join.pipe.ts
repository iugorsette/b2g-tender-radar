import { Pipe, PipeTransform } from '@angular/core';

@Pipe({ name: 'join' })
export class JoinPipe implements PipeTransform {
  transform(items: readonly string[]): string {
    return items.join(', ');
  }
}
