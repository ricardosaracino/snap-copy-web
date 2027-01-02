import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { TransferApi } from '../../api/transfer-api';
import { mockObjectUrls } from '../../files/test/object-urls';

/** Queue and decryption tests use successful acknowledgements. Delivery tests exercise HTTP. */
export function mockDownloadClaims() {
  const api = TestBed.inject(TransferApi);
  vi.spyOn(api, 'confirm').mockReturnValue(of({ burned: false }));
  vi.spyOn(api, 'release').mockReturnValue(of(undefined));
}

export const originalHeaders = { 'X-Snap-Copy-Claim': 'c'.repeat(43) };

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
