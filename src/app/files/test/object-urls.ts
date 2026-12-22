import { vi } from 'vitest';

export function mockObjectUrls(nextUrl: () => string) {
  const create = vi.fn(nextUrl);
  const revoke = vi.fn<(url: string) => void>();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL = create;
      static override revokeObjectURL = revoke;
    },
  );
  return { create, revoke };
}
