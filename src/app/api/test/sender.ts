import type { HttpRequest } from '@angular/common/http';
import type { TestRequest } from '@angular/common/http/testing';
import { NEVER, of } from 'rxjs';
import { vi } from 'vitest';
import { TransferEvents } from '../../transfer/transfer-events';
import type { FileResponse, TransferGrant } from '../api.models';
import { TransferApi } from '../transfer-api';

export function senderGrant(
  writeToken = 'a'.repeat(43),
  expiresAt = new Date(Date.now() + 60_000).toISOString(),
): TransferGrant {
  return {
    writeToken,
    expiresAt,
    receiptToken: 'b'.repeat(43),
    recoveryToken: 'c'.repeat(43),
  };
}

export function flushSender(request: TestRequest, grant: TransferGrant): void {
  request.flush(grant, { headers: { 'Transfer-Expires-At': grant.expiresAt } });
}

export function mockSender() {
  vi.spyOn(TransferEvents.prototype, 'refreshes').mockReturnValue(NEVER);
  return vi.spyOn(TransferApi.prototype, 'createTransfer').mockImplementation(() => of(senderGrant()));
}

export function fileUuid(index: number): string {
  return 'f11e0000-0000-4000-8000-' + String(index).padStart(12, '0');
}

export function uploadedName(request: HttpRequest<unknown>): string | undefined {
  const file = request.body instanceof FormData ? request.body.get('file') : null;
  return file instanceof File ? file.name : undefined;
}

export function uploadResponse(
  file: File,
  expiresAt = new Date(Date.now() + 3_600_000).toISOString(),
): FileResponse {
  return {
    uuid: crypto.randomUUID(),
    burn: false,
    filename: file.name,
    size: file.size,
    expiresAt,
    thumbnailUrl: null,
    thumbnailLargeUrl: null,
  };
}

export function flushUpload(request: TestRequest, expiresAt?: string): FileResponse {
  const file = (request.request.body as FormData).get('file') as File;
  const saved = uploadResponse(file, expiresAt);
  request.flush(saved);
  return saved;
}
