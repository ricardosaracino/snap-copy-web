import { DOCUMENT, inject } from '@angular/core';

/** Keep temporary browser URLs alive until the download starts or the page is closed. */
export function browserDownload() {

  const document = inject(DOCUMENT);

  const objectUrls = new Map<string, ReturnType<typeof setTimeout>>();

  function releaseUrls(): void {

    for (const [url, timer] of objectUrls) {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    }

    objectUrls.clear();
  }

  function save(blob: Blob, filename: string, disposition: string | null): void {

    const link = document.createElement('a');

    link.download = attachmentFilename(disposition, filename);
    link.hidden = true;

    const url = URL.createObjectURL(blob);

    try {

      link.href = url;
      document.body.append(link);
      link.click();

    } catch (error) {

      URL.revokeObjectURL(url);

      throw error;

    } finally {

      link.remove();
    }

    // Give the browser time to consume the Blob before releasing the download URL.
    objectUrls.set(
      url,
      setTimeout(() => {

        URL.revokeObjectURL(url);

        objectUrls.delete(url);
      }, 60_000),
    );
  }

  return { save, releaseUrls };
}

function attachmentFilename(disposition: string | null, fallback: string): string {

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

      const filename = decodeURIComponent(encoded);

      if (filename) {
        return filename;
      }

    } catch {
      // A malformed extended filename can still have a usable plain filename.
    }
  }

  return plain || fallback;
}
