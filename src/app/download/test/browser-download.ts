import { vi } from 'vitest';
import { mockObjectUrls } from '../../files/test/object-urls';

/** Record the link at click time, before the browser provider releases it. */
export function mockBrowserDownloads(nextUrl?: () => string) {
  let sequence = 0;
  const urls = mockObjectUrls(nextUrl ?? (() => 'blob:download-' + ++sequence));
  const saved: { filename: string; href: string; connected: boolean }[] = [];
  const dispatch = vi.spyOn(HTMLAnchorElement.prototype, 'dispatchEvent').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ filename: this.download, href: this.href, connected: this.isConnected });
    return true;
  });
  return {
    ...urls,
    dispatch,
    saved,
    get names() {
      return saved.map((file) => file.filename);
    },
  };
}
