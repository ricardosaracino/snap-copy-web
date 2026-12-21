import { Pipe, PipeTransform } from '@angular/core';

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];

@Pipe({ name: 'fileSize' })
export class FileSizePipe implements PipeTransform {

  transform(bytes: number): string {

    if (bytes === 0) {
      return '0 B';
    }

    const unit = Math.min(Math.floor(Math.log2(bytes) / 10), UNITS.length - 1);

    return `${Math.round(bytes / 1024 ** unit)} ${UNITS[unit]}`;
  }
}
