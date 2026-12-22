import { of } from 'rxjs';
import { vi } from 'vitest';
import type { FileResponse } from '../api.models';
import { TransferApi } from '../transfer-api';

export function mockSender() {
  return vi.spyOn(TransferApi.prototype, 'createTransfer').mockImplementation(() => of({
    writeToken: 'a'.repeat(43),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }));
}

export function slugFor(file: File): string {
  const bytes = new TextEncoder().encode(file.name);
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function uploadResponse(
  file: File,
  expiresAt = new Date(Date.now() + 3_600_000).toISOString(),
): FileResponse {
  return {
    slug: slugFor(file),
    filename: file.name,
    size: file.size,
    expiresAt,
    thumbnailUrl: null,
    thumbnailLargeUrl: null,
  };
}
