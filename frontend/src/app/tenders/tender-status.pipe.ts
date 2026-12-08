import { Pipe, PipeTransform } from '@angular/core';
import { statusLabel, TenderStatus } from '../shared/radar-api';

@Pipe({ name: 'tenderStatus' })
export class TenderStatusPipe implements PipeTransform {
  transform(status: TenderStatus, sourceStatus: string | null): string {
    return status === 'SUSPENDED' && sourceStatus ? sourceStatus : statusLabel[status];
  }
}
