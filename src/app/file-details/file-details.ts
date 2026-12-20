import { Component, input } from '@angular/core';
import { FileMetadata } from '../file-metadata/file-metadata';
import { FilePreview, PreviewSource } from '../file-preview/file-preview';

@Component({
  host: { class: 'flex min-w-0 flex-1 items-center gap-4' },
  imports: [FileMetadata, FilePreview],
  selector: 'app-file-details',
  styleUrl: './file-details.scss',
  templateUrl: './file-details.html',
})
export class FileDetails {

  readonly filename = input.required<string>();

  readonly size = input.required<number>();

  readonly expiresAt = input<string>();

  readonly expired = input.required<boolean>();

  readonly src = input<PreviewSource>();

  readonly largeSrc = input<string | null>();
}
