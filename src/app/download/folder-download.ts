import { defer, finalize, from, Observable } from 'rxjs';
import type { DownloadProvider } from './download-provider';

export class FolderDownloadProvider implements DownloadProvider {

  readonly concurrency = 1;

  // The writable stream has already closed when save completes.
  readonly writeGraceMs = 0;

  constructor(private readonly folder: FileSystemDirectoryHandle) {
  }

  save(blob: Blob, filename: string): Observable<void> {

    return defer(() => {

      const controller = new AbortController();

      return from(this.write(blob, filename, controller.signal)).pipe(
        finalize(() => controller.abort()),
      );
    });
  }

  private async write(blob: Blob, filename: string, signal: AbortSignal): Promise<void> {

    const file = await this.newFile(filename, signal);

    let stream: FileSystemWritableFileStream | undefined;

    try {

      signal.throwIfAborted();
      stream = await file.createWritable();
      signal.throwIfAborted();

      await stream.write(blob);

      signal.throwIfAborted();

      // Closing commits the file. The queue must not advance until this resolves.
      await stream.close();

    } catch (error) {

      await stream?.abort().catch(() => undefined);

      // A failed write can leave an empty file from getFileHandle({ create: true }).
      await this.removeEmptyFile(file).catch(() => undefined);

      throw error;
    }
  }

  private async removeEmptyFile(file: FileSystemFileHandle): Promise<void> {

    const current = await this.folder.getFileHandle(file.name);

    if ((await current.isSameEntry(file)) && (await current.getFile()).size === 0) {
      await this.folder.removeEntry(file.name);
    }
  }

  private async exists(name: string): Promise<boolean> {

    try {

      await this.folder.getFileHandle(name);

      return true;

    } catch (error) {

      if (error instanceof DOMException && error.name === 'NotFoundError') {
        return false;
      }

      if (error instanceof DOMException && error.name === 'TypeMismatchError') {
        // A directory already has this name.
        return true;
      }

      throw error;
    }
  }

  private async newFile(filename: string, signal: AbortSignal): Promise<FileSystemFileHandle> {

    const name = localFilename(filename);

    const dot = name.lastIndexOf('.');

    const stem = dot > 0 ? name.slice(0, dot) : name;

    const extension = dot > 0 ? name.slice(dot) : '';

    for (let index = 0; ; index++) {
      signal.throwIfAborted();

      const candidate = index ? stem + ' (' + index + ')' + extension : name;

      if (await this.exists(candidate)) {
        continue;
      }

      signal.throwIfAborted();

      const file = await this.folder.getFileHandle(candidate, { create: true });

      // Another writer may have created the file between the lookup and creation.
      if ((await file.getFile()).size === 0) {
        return file;
      }
    }
  }
}

/** Keep the remote name within the chosen folder and avoid reserved Windows device names. */
function localFilename(filename: string): string {

  const name = filename.replace(/[\p{Cc}<>:"/\\|?*]/gu, '_').replace(/[. ]+$/, '') || 'download';

  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name) ? '_' + name : name;
}
