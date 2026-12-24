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
import { TransferConfirmationDialog } from '../transfer/transfer-confirmation-dialog/transfer-confirmation-dialog';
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
    TransferConfirmationDialog,
    TransferKeyPrompt,
    TransferMessage,
    TransferProgressBar,
    TransferStatus,
    TransferSummary,
  ],
})
export class Upload {

  protected readonly upload = uploadSignal(uuidv4());

  // The queue finishes earlier batches first. The list shows the latest batch at the top.
  protected readonly displayFiles = signal<readonly PreviewFile[]>([]);

  protected readonly shareDialogVisible = signal(false);

  protected readonly foldersSkipped = signal(false);

  protected readonly rejections = signal<readonly { filename: string; message: string }[]>([]);

  protected readonly deleteError = signal<string | null>(null);

  protected readonly retryButtonOptions = computed(() => ({
    disabled: !this.upload.canRetry(),
  }));

  private readonly sanitizer = inject(DomSanitizer);

  private readonly confirmation = viewChild(TransferConfirmationDialog);

  private readonly previews = new Map<File, string>();

  private readonly fileUpload = viewChild.required(FileUpload);

  constructor() {

    resetTransferScroll(this.upload.uuid, this.upload.locked);

    inject(DestroyRef).onDestroy(() => this.clearPreviews());

    if (this.upload.secure) {
      syncSecureTransferTitle(this.upload.locked);
    }

    effect(() => {

      if (!this.upload.canShare()) {
        this.shareDialogVisible.set(false);
      }
    });

    effect(() => {

      for (const file of this.upload.expiredFiles()) {
        this.releasePreview(file);
      }
    });

    let uuid = this.upload.uuid();

    effect(() => {

      if (uuid === this.upload.uuid()) {
        return;
      }

      uuid = this.upload.uuid();

      this.confirmation()?.close();

      this.clearFeedback();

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

  private clearFeedback(foldersSkipped = false): void {

    this.foldersSkipped.set(foldersSkipped);

    this.rejections.set([]);

    this.deleteError.set(null);
  }

  protected onSelect(event: FileSelectEvent): void {

    const { currentFiles } = event;

    const folders = droppedFolders(event);

    this.clearFeedback(folders.size > 0);

    const accepted = this.upload.filterSelection(
      folders.size ? currentFiles.filter((file) => !folders.has(file)) : currentFiles,
    );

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

      if (known.has(file)) {
        currentFiles[count++] = file;
      } else {
        added.push(file);
      }
    }

    // Stable sorting keeps equal timestamps in selection order, including on retry.
    added.sort((a, b) => a.lastModified - b.lastModified);

    for (const file of added) {
      currentFiles[count++] = file;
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

  protected toggleUploads(): void {

    if (this.upload.paused()) {
      this.trackUploads(this.upload.resumeUploads());
    } else {
      this.upload.cancelUploads();
    }
  }

  protected confirmDelete(event: Event, file?: File): void {

    const files = this.displayFiles();

    this.confirmation()?.open({
      ...this.deletePrompt(file),
      opener: event.currentTarget,
      accept: () => {

        // A confirmation only applies to the list shown when the dialog opened.
        if (files !== this.displayFiles() || this.upload.uploading() || this.upload.deleting()) {
          return;
        }

        if (file) {
          this.remove(event, file);
        } else {
          this.deleteAll();
        }
      },
    });
  }

  private deletePrompt(file?: File) {

    if (file) {
      return this.upload.completedFiles().has(file)
        ? {
          header: 'Delete file?',
          message: `“${file.name}” will be deleted from the server. Anyone with the link will lose access to this file.`,
          acceptLabel: 'Delete',
        }
        : {
          header: 'Remove file?',
          message: `“${file.name}” will be removed from the upload list.`,
          acceptLabel: 'Remove',
        };
    }

    const count = this.displayFiles().length;

    const uploaded = this.upload.results().length;

    let message = `This will remove ${count} ${count === 1 ? 'file' : 'files'} from the upload list.`;

    if (uploaded) {
      message += ` It will also delete ${uploaded} uploaded ${uploaded === 1 ? 'file' : 'files'} from the server.`;
    }

    return { header: 'Delete all files?', message, acceptLabel: 'Delete All' };
  }

  private deleteAll(): void {

    this.clearFeedback();

    this.upload.deleteAll(this.displayFiles()).subscribe(({ file, deleted }) => {

      if (!deleted) {
        this.deleteError.set('Some files could not be deleted. Try again.');

        return;
      }

      if (this.removeFromQueue(file)) {
        this.removeRow(file);
        this.fileUpload().cd.markForCheck();
      } else {
        this.syncAfterDeletion();
      }
    });
  }

  private remove(event: Event, file: File): void {

    const uploader = this.fileUpload();

    if (this.upload.completedFiles().has(file)) {
      this.deleteError.set(null);

      this.upload.deleteUploadedFile(file).subscribe({
        next: () => this.syncAfterDeletion(),
        error: () => this.deleteError.set('The file could not be deleted. Try removing it again.'),
      });

      return;
    }

    const index = uploader.files.indexOf(file);

    if (index >= 0) {
      uploader.remove(event, index);
    }
  }

  protected onRemoveFile(file: File): void {

    this.upload.removePendingFile(file);

    this.removeRow(file);
  }

  private removeRow(file: File): void {

    this.displayFiles.update((files) => files.filter((item) => item !== file));

    this.releasePreview(file);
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

  private removeFromQueue(file: File): boolean {

    const files = this.fileUpload().files;

    const index = files.indexOf(file);

    if (index === -1) {
      return false;
    }

    files.splice(index, 1);

    return true;
  }

  private syncAfterDeletion(): void {

    const uploader = this.fileUpload();

    uploader.uploadedFiles = this.upload.results().map((result) => result.file);

    uploader.cd.markForCheck();

    const remaining = new Set([...uploader.files, ...uploader.uploadedFiles]);

    this.displayFiles.update((files) => files.filter((item) => remaining.has(item)));

    for (const preview of this.previews.keys()) {
      if (!remaining.has(preview)) {
        this.releasePreview(preview);
      }
    }
  }

  private trackUploads(outcomes: Observable<UploadOutcome>): void {

    outcomes.subscribe((outcome) => {

      if (outcome.status === 'failed') {
        return;
      }

      const uploader = this.fileUpload();

      const { file } = outcome;

      this.removeFromQueue(file);

      if (outcome.status === 'rejected') {
        this.removeRow(file);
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
