import { DatePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { FileSizePipe } from '../file-size-pipe';

@Component({
  host: {
    class: 'block text-sm text-muted-color',
  },
  imports: [DatePipe, FileSizePipe],
  selector: 'app-file-metadata',
  styleUrl: './file-metadata.scss',
  templateUrl: './file-metadata.html',
})
export class FileMetadata {

  readonly size = input.required<number>();

  readonly expiresAt = input<string>();

  readonly expired = input(false);
}
