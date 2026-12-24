import { concatMap, defer, Observable, of, timer } from 'rxjs';
import type { DownloadProvider } from './download-provider';

// Chromium silently drops download clicks after ten in a second, even for local Blob URLs.
// Leave headroom and share the window across batches, retries and individual downloads.
const SAVE_LIMIT = 6;

const SAVE_WINDOW_MS = 1_100;

/** Save through the browser's download manager and retain temporary URLs until it takes over. */
export class BrowserDownloadProvider implements DownloadProvider {

  readonly concurrency = 1;

  // Browser downloads have no close event. Allow for a write crossing a second boundary.
  readonly writeGraceMs = 250;

  private readonly objectUrls = new Map<string, ReturnType<typeof setTimeout>>();

  private readonly saveTimes: number[] = [];

  constructor(private readonly document: Document) {
  }

  save(blob: Blob, filename: string): Observable<void> {

    return defer(() => {

      if (this.saveTimes.length === SAVE_LIMIT) {
        const wait = Math.ceil(this.saveTimes[0] + SAVE_WINDOW_MS - performance.now());

        if (wait > 0) {
          // Recheck on wake-up because other files can finish at the same time.
          return timer(wait).pipe(concatMap(() => this.save(blob, filename)));
        }

        this.saveTimes.shift();
      }

      const link = this.document.createElement('a');

      link.download = filename;
      link.hidden = true;

      const url = URL.createObjectURL(blob);

      try {

        link.href = url;
        this.document.body.append(link);
        link.click();
        this.saveTimes.push(performance.now());

      } catch (error) {

        URL.revokeObjectURL(url);

        throw error;

      } finally {

        link.remove();
      }

      // Give the browser time to consume the Blob before releasing the download URL.
      this.objectUrls.set(
        url,
        setTimeout(() => {

          URL.revokeObjectURL(url);

          this.objectUrls.delete(url);
        }, 60_000),
      );

      return of(undefined);
    });
  }

  releaseUrls(): void {

    for (const [url, timer] of this.objectUrls) {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    }

    this.objectUrls.clear();
  }
}
