import { Observable, timer } from 'rxjs';

// Chromium silently drops download clicks after ten in a second, even for local Blob URLs.
// Leave headroom and share the window across batches, retries and individual downloads.
const SAVE_LIMIT = 6;

const SAVE_WINDOW_MS = 1_100;

/** Save through the browser's download manager and retain temporary URLs until it takes over. */
export class BrowserDownloadProvider {

  private readonly objectUrls = new Map<string, ReturnType<typeof setTimeout>>();

  private readonly saveTimes: number[] = [];

  constructor(private readonly document: Document) {}

  save(blob: Blob, filename: string): Observable<void> {

    return new Observable<void>((subscriber) => {

      if (this.saveTimes.length === SAVE_LIMIT) {
        const wait = Math.ceil(this.saveTimes[0] + SAVE_WINDOW_MS - performance.now());

        if (wait > 0) {
          // Recheck on wake-up because other files can finish at the same time.
          subscriber.add(
            timer(wait).subscribe(() => this.save(blob, filename).subscribe(subscriber)),
          );

          return;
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

        const click = new MouseEvent('click', { bubbles: true, cancelable: true });

        if (!link.dispatchEvent(click)) {
          throw new DOMException('Download cancelled.', 'AbortError');
        }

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

      subscriber.next();
      subscriber.complete();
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
