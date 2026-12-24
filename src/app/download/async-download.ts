import { Observable } from 'rxjs';
import type { BrowserDownloadProvider } from './browser-download';
import type { DownloadProvider } from './download-provider';

/** Limit memory use on mobile and leave HTTP/1.1 connections available for other requests. */
export class AsyncDownloadProvider implements DownloadProvider {

  readonly concurrency = 3;

  constructor(private readonly browser: BrowserDownloadProvider) {
  }

  save(blob: Blob, filename: string): Observable<void> {

    return this.browser.save(blob, filename);
  }
}
