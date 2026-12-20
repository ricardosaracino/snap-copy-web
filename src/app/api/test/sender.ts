import { of } from 'rxjs';
import { vi } from 'vitest';
import { TransferApi } from '../transfer-api';

export function mockSender() {
  return vi.spyOn(TransferApi.prototype, 'createTransfer').mockImplementation(() => of({
    writeToken: 'a'.repeat(43),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }));
}
