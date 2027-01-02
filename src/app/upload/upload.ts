import { Location } from '@angular/common';
import {
  Component,
  DestroyRef,
  effect,
  inject,
  Injector,
  SecurityContext,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { Button } from '@openng/optimus-ui/button';
import { FileSelectEvent, FileUpload, FileUploadHandlerEvent } from '@openng/optimus-ui/fileupload';
import { Observable } from 'rxjs';
import { FileDetails } from '../files/file-details/file-details';
import { PageSeoStrategy } from '../page-seo';
import { FileRemoval, fileRemovalSignal } from '../transfer/file-removal-signal';
import { ShareDialog } from '../transfer/share-dialog/share-dialog';
import { TransferConfirmationDialog } from '../transfer/transfer-confirmation-dialog/transfer-confirmation-dialog';
import { TransferIcon } from '../transfer/transfer-icon/transfer-icon';
import { TransferKeyNotice } from '../transfer/transfer-key-prompt/transfer-key-notice/transfer-key-notice';
import { TransferKeyPrompt } from '../transfer/transfer-key-prompt/transfer-key-prompt';
import { TransferMessage } from '../transfer/transfer-message/transfer-message';
import { syncTransferPage } from '../transfer/transfer-page';
import { TransferProgressBar } from '../transfer/transfer-progress-bar/transfer-progress-bar';
import { TransferStatus } from '../transfer/transfer-status/transfer-status';
import { TransferSummary } from '../transfer/transfer-summary/transfer-summary';
import { UploadItem, UploadOutcome, uploadSignal, uploadTokenPrefix } from './upload-signal';

interface PreviewFile extends UploadItem {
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
    RouterLink,
    ShareDialog,
    TransferConfirmationDialog,
    TransferIcon,
    TransferKeyNotice,
    TransferKeyPrompt,
    TransferMessage,
    TransferProgressBar,
    TransferStatus,
    TransferSummary,
  ],
})
export class Upload {

  protected readonly upload = uploadSignal();

  // The queue finishes earlier batches first. The list shows the latest batch at the top.
  protected readonly displayFiles = signal<readonly PreviewFile[]>([]);

  protected readonly removals = fileRemovalSignal(
    this.displayFiles,
    (file) => file.name,
    ({ name, size, type }) => ({ name, size, type }),
  );

  protected readonly foldersSkipped = signal(false);

  protected readonly rejections = signal<readonly { filename: string; message: string }[]>([]);

  protected readonly deleteError = signal<'file' | 'all' | null>(null);

  private readonly sanitizer = inject(DomSanitizer);

  private readonly confirmation = viewChild(TransferConfirmationDialog);

  private readonly previews = new Map<UploadItem, string>();

  private readonly fileUpload = viewChild.required(FileUpload);

  constructor() {

    syncTransferPage(this.upload);

    this.upload.restored
      .pipe(takeUntilDestroyed())
      .subscribe((files) => this.displayFiles.set(files));

    this.upload.burnedFiles
      .pipe(takeUntilDestroyed())
      .subscribe((files) => this.removeFiles(files, 'burned'));

    const injector = inject(Injector);

    let address: string | undefined;

    effect(() => {

      const token = this.upload.delivery()?.recoveryToken;

      const path = this.upload.secure ? '/secure' : '';

      const fragment = token && !this.upload.statusRevoked() ? '#' + uploadTokenPrefix + token : '';

      const next = token ? path + '/upload/' + this.upload.uuid() + fragment : undefined;

      if (next === address) {
        return;
      }

      const location = injector.get(Location);

      const seo = injector.get(PageSeoStrategy);

      if (next) {
        location.replaceState(next, '', location.getState());
        seo.privateUpload();
      } else {
        location.replaceState(path || '/', '', location.getState());
        seo.updateTitle(injector.get(Router).routerState.snapshot);
      }

      address = next;
    });

    inject(DestroyRef).onDestroy(() => this.clearPreviews());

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

      this.removals.clear();

      this.displayFiles.set([]);

      this.clearPreviews();

      // Only ordinary Standard Copy keeps the widget mounted between transfers.
      if (!this.upload.secure && !this.upload.link()) {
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
      this.upload.pauseUploads();
    }
  }

  protected confirmDelete(event: Event, file?: UploadItem): void {

    const files = this.displayFiles();

    this.confirmation()?.open({
      ...(file
        ? {
            action: this.upload.completedFiles().has(file) ? 'delete' : 'remove',
            filename: file.name,
          }
        : { action: 'delete-all', count: files.length, uploaded: this.upload.results().length }),
      opener: event.currentTarget,
      isCurrent: () =>
        files === this.displayFiles() && !this.upload.uploading() && !this.upload.deleting(),
      accept: () => {

        if (file) {
          this.remove(event, file);
        } else {
          this.deleteAll();
        }
      },
    });
  }

  private deleteAll(): void {

    this.clearFeedback();

    const uploaded = this.upload.completedFiles();

    this.upload.deleteAll(this.displayFiles()).subscribe(({ file, deleted }) => {

      if (!deleted) {
        this.deleteError.set('all');

        return;
      }

      this.removeFiles(new Set([file]), uploaded.has(file) ? 'deleted' : undefined);
    });
  }

  private remove(event: Event, file: UploadItem): void {

    const uploader = this.fileUpload();

    if (this.upload.completedFiles().has(file)) {
      this.deleteError.set(null);

      this.upload.deleteUploadedFile(file).subscribe({
        next: () => this.removeFiles(new Set([file]), 'deleted'),
        error: () => this.deleteError.set('file'),
      });

      return;
    }

    const index = uploader.files.findIndex((entry) => entry === file);

    if (index >= 0) {
      uploader.remove(event, index);
    }
  }

  protected onRemoveFile(file: File): void {

    this.upload.removePendingFile(file);

    this.removeRow(file);
  }

  private removeRow(file: UploadItem): void {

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

  private releasePreview(file: UploadItem): void {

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

  private removeFromList(files: File[], file: UploadItem): void {

    const index = files.findIndex((entry) => entry === file);

    if (index >= 0) {
      files.splice(index, 1);
    }
  }

  private removeFiles(removed: ReadonlySet<UploadItem>, removal?: FileRemoval): void {

    if (removal) {
      this.removals.show((file) => removed.has(file), removal);
    }

    const uploader = this.fileUpload();

    // Keep the widget's arrays in place so it does not recreate local previews.
    for (const list of [uploader.files, uploader.uploadedFiles]) {
      let count = 0;

      for (const file of list) {
        if (!removed.has(file)) {
          list[count++] = file;
        }
      }

      list.length = count;
    }

    this.displayFiles.update((files) => files.filter((item) => !removed.has(item)));

    for (const file of removed) {
      this.releasePreview(file);
    }

    uploader.cd.markForCheck();
  }

  private trackUploads(outcomes: Observable<UploadOutcome>): void {

    outcomes.subscribe((outcome) => {

      if (outcome.status === 'failed') {
        return;
      }

      const uploader = this.fileUpload();

      const { file } = outcome;

      this.removeFromList(uploader.files, file);

      if (outcome.status === 'rejected') {
        this.removeRow(file);
        this.rejections.update((items) => [
          ...items,
          { filename: file.name, message: outcome.message },
        ]);
      } else {
        if (outcome.replaced && outcome.replaced !== file) {
          this.removeFromList(uploader.uploadedFiles, outcome.replaced);
          this.removeRow(outcome.replaced);
        }

        uploader.uploadedFiles.push(file);
      }

      uploader.cd.markForCheck();
    });
  }
}
