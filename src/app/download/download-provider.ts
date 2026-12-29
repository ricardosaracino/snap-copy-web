import { DOCUMENT, inject } from '@angular/core';
import { defer, from, map, Observable, of } from 'rxjs';
import { BrowserDownloadProvider } from './browser-download';
import { FolderDownloadProvider } from './folder-download';

export type DownloadMode = 'async' | 'sequential';

export interface DownloadProvider {
  readonly concurrency: number;

  /** Allow for pending disk writes before the next clock second. Omit for unordered saves. */
  readonly writeGraceMs?: number;

  /** Emit once the save request has been sent or the destination file has closed. */
  save(blob: Blob, filename: string): Observable<void>;
}

type PickerWindow = Window & {
  showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
};

/** Keep browser URLs local to the page and the selected directory local to a single batch. */
export function downloadProviders() {

  const document = inject(DOCUMENT);

  const browser = new BrowserDownloadProvider(document);

  // Use the same browser save queue, without the sequential write delay.
  const parallel: DownloadProvider = {
    concurrency: 3,
    save: (blob, filename) => browser.save(blob, filename),
  };

  const view = document.defaultView as PickerWindow | null;

  function choose(count: number, mode: DownloadMode | null): Observable<DownloadProvider> {

    return defer(() => {

      if (mode === 'async') {
        return of(parallel);
      }

      if (mode === 'sequential' && count > 1 && typeof view?.showDirectoryPicker === 'function') {
        return from(view.showDirectoryPicker({ mode: 'readwrite' })).pipe(
          map((folder) => new FolderDownloadProvider(folder)),
        );
      }

      return of(browser);
    });
  }

  return { choose, reset: () => browser.releaseUrls() };
}

export function attachmentFilename(disposition: string | null, fallback: string): string {

  if (!disposition) {
    return fallback;
  }

  let plain: string | undefined;
  let encoded: string | undefined;

  const parameters = disposition.matchAll(
    /(?:^|;)\s*([^=;\s]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/g,
  );

  for (const parameter of parameters) {
    const name = parameter[1].toLowerCase();

    const value =
      parameter[2] !== undefined ? parameter[2].replace(/\\(.)/g, '$1') : parameter[3].trim();

    if (name === 'filename') {
      plain = value;
    } else if (name === 'filename*') {
      encoded = /^UTF-8'[^']*'(.*)$/i.exec(value)?.[1];
    }
  }

  if (encoded) {
    try {

      return decodeURIComponent(encoded);

    } catch {
      // A malformed extended filename can still have a usable plain filename.
    }
  }

  return plain || fallback;
}
