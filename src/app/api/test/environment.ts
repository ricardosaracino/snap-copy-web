import type { PublicEnvironment } from '../environment-api';

export const environmentFixture = {
  maxFileBytes: 25_000_000,
  maxFilesPerTransfer: 12,
  maxTransferBytes: 512 * 1024 ** 2,
  uploadRetentionMinutes: 30,
} satisfies PublicEnvironment;
