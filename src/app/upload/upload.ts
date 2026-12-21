import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  SecurityContext,
  signal,
  viewChild,
} from '@angular/core';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { Button } from '@openng/optimus-ui/button';
import { FileSelectEvent, FileUpload, FileUploadHandlerEvent } from '@openng/optimus-ui/fileupload';
import { Observable } from 'rxjs';
import { v4 as uuidv4 } from 'uuid';
import { FileDetails } from '../files/file-details/file-details';
import { syncSecureTransferTitle } from '../page-seo';
import { TransferKeyPrompt } from '../transfer/transfer-key-prompt/transfer-key-prompt';
import { TransferMessage } from '../transfer/transfer-message/transfer-message';
import { TransferProgressBar } from '../transfer/transfer-progress-bar/transfer-progress-bar';
import { resetTransferScroll } from '../transfer/transfer-scroll';
import { TransferStatus } from '../transfer/transfer-status/transfer-status';
import { TransferSummary } from '../transfer/transfer-summary/transfer-summary';
import { ShareDialog } from './share-dialog/share-dialog';
import { UploadOutcome, uploadSignal } from './upload-signal';

interface PreviewFile extends File {
  readonly objectURL?: SafeUrl;
}

function droppedFolders({ originalEvent, files }: FileSelectEvent): Set<File> {

  const folders = new Set<File>();

  if (originalEvent.type !== 'drop') {
    return folders;
  }

  const { dataTransfer } = originalEvent as DragEvent;

  // Only file items have a corresponding entry in the drop's FileList.
  let fileIndex = 0;

  for (const item of dataTransfer?.items ?? []) {
    if (item.kind !== 'file') {
      continue;
    }

    const file = files[fileIndex++];

    if (item.webkitGetAsEntry?.()?.isDirectory) {
      folders.add(file);
    }
  }

  return folders;
}

@Component({
  host: {
    class: 'flex min-h-full flex-col',
    '(window:pagehide)': 'upload.lock()',
  },
  selector: 'app-upload',
  styleUrl: './upload.scss',
  templateUrl: './upload.html',
  imports: [
    Button,
    FileDetails,
    FileUpload,
    ShareDialog,
    TransferKeyPrompt,
    TransferMessage,
    TransferProgressBar,
    TransferStatus,
    TransferSummary,
  ],
})
export class Upload {

  protected readonly upload = uploadSignal(uuidv4());

  protected readonly completedFiles = this.upload.completedFiles;

  protected readonly canShare = this.upload.canShare;

  protected readonly failedFiles = this.upload.failedFiles;

  // The widget keeps pending files in arrival order. Display newer selections first.
  protected readonly displayFiles = signal<readonly PreviewFile[]>([]);

  protected readonly shareDialogVisible = signal(false);

  protected readonly foldersSkipped = signal(false);

  protected readonly rejections = signal<readonly { filename: string; message: string }[]>([]);

  protected readonly deleteFailed = signal(false);

  protected readonly retryButtonOptions = computed(() => ({
    disabled: !this.upload.canRetry(),
  }));

  private readonly sanitizer = inject(DomSanitizer);

  private readonly previews = new Map<File, string>();

  private readonly fileUpload = viewChild.required(FileUpload);

  constructor() {

    resetTransferScroll(this.upload.uuid, this.upload.locked);

    inject(DestroyRef).onDestroy(() => this.clearPreviews());

    if (this.upload.secure) {
      syncSecureTransferTitle(this.upload.locked);
    }

    effect(() => {

      if (!this.canShare()) {
        this.shareDialogVisible.set(false);
      }
    });

    let uuid = this.upload.uuid();

    effect(() => {

      if (uuid === this.upload.uuid()) {
        return;
      }

      uuid = this.upload.uuid();

      this.foldersSkipped.set(false);

      this.rejections.set([]);

      this.deleteFailed.set(false);

      this.displayFiles.set([]);

      this.clearPreviews();

      // Secure Share removes the widget when it returns to the key prompt.
      if (!this.upload.secure) {
        const uploader = this.fileUpload();

        uploader.uploadedFiles = [];
        uploader.clear();
        uploader.cd.markForCheck();
      }
    });
  }

  protected onSelect(event: FileSelectEvent): void {

    const { currentFiles } = event;

    const folders = droppedFolders(event);

    this.foldersSkipped.set(folders.size > 0);

    this.rejections.set([]);

    this.deleteFailed.set(false);

    const accepted = this.upload.filterSelection(currentFiles.filter((file) => !folders.has(file)));

    const known = new Set(this.displayFiles());

    const added: File[] = [];

    // Compact in place because assigning to FileUpload.files recreates all image previews.
    let count = 0;

    for (const file of currentFiles) {
      this.trackPreview(file);

      if (!accepted.delete(file)) {
        if (!known.has(file)) {
          this.releasePreview(file);
        }

        continue;
      }

      currentFiles[count++] = file;

      if (!known.has(file)) {
        added.push(file);
      }
    }

    currentFiles.length = count;

    this.fileUpload().cd.markForCheck();

    if (added.length > 0) {
      this.displayFiles.update((files) => [...added, ...files]);
      this.trackUploads(this.upload.upload(added));
    }
  }

  protected onRetry(event: FileUploadHandlerEvent): void {

    this.trackUploads(this.upload.retryFailed(event.files));
  }

  protected remove(event: Event, file: File): void {

    if (this.upload.uploading() || this.upload.deleting()) {
      return;
    }

    const uploader = this.fileUpload();

    if (this.completedFiles().has(file)) {
      this.removeUploadedFile(file);

      return;
    }

    const index = uploader.files.indexOf(file);

    if (index >= 0) {
      uploader.remove(event, index);
    }
  }

  protected onRemoveFile(file: File): void {

    this.upload.dismissFailure(file);

    this.displayFiles.update((files) => files.filter((item) => item !== file));

    this.releasePreview(file);
  }

  private removeUploadedFile(file: File): void {

    this.deleteFailed.set(false);

    this.upload.deleteUploadedFile(file).subscribe({
      next: () => {

        this.syncUploadedFiles();

        const uploader = this.fileUpload();

        const remaining = new Set([...uploader.files, ...uploader.uploadedFiles]);

        this.displayFiles.update((files) => files.filter((item) => remaining.has(item)));

        for (const preview of this.previews.keys()) {
          if (!remaining.has(preview)) {
            this.releasePreview(preview);
          }
        }
      },
      error: () => this.deleteFailed.set(true),
    });
  }

  private trackPreview(file: PreviewFile): void {

    if (!file.objectURL) {
      return;
    }

    // Optimus replaces pending previews on each selection, even for previously queued files.
    const url = this.sanitizer.sanitize(SecurityContext.URL, file.objectURL);

    if (url && url !== this.previews.get(file)) {
      this.releasePreview(file);
      this.previews.set(file, url);
    }
  }

  private releasePreview(file: File): void {

    const url = this.previews.get(file);

    if (url) {
      URL.revokeObjectURL(url);
      this.previews.delete(file);
    }
  }

  private clearPreviews(): void {

    for (const url of this.previews.values()) {
      URL.revokeObjectURL(url);
    }

    this.previews.clear();
  }

  private syncUploadedFiles(): void {

    const uploader = this.fileUpload();

    uploader.uploadedFiles = this.upload.results().map((result) => result.file);

    uploader.cd.markForCheck();
  }

  private trackUploads(outcomes: Observable<UploadOutcome>): void {

    outcomes.subscribe((outcome) => {

      if (outcome.status === 'failed') {
        return;
      }

      const uploader = this.fileUpload();

      const { file } = outcome;

      const index = uploader.files.indexOf(file);

      if (index !== -1) {
        uploader.files.splice(index, 1);
      }

      if (outcome.status === 'rejected') {
        this.displayFiles.update((items) => items.filter((item) => item !== file));
        this.releasePreview(file);
        this.rejections.update((items) => [
          ...items,
          { filename: file.name, message: outcome.message },
        ]);
      } else {
        uploader.uploadedFiles.push(file);
      }

      uploader.cd.markForCheck();
    });
  }
}
