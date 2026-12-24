import { vi } from 'vitest';

/** Simulate files becoming visible only after the writable stream has closed. */
export function mockDownloadFolder() {
  const files = new Map<string, Blob>();
  const write = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const close = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const abort = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const folder = {
    async getFileHandle(name: string, { create }: FileSystemGetFileOptions = {}) {
      if (!files.has(name)) {
        if (!create) {
          throw new DOMException('No such file', 'NotFoundError');
        }
        files.set(name, new Blob());
      }
      return {
        name,
        getFile: async () => files.get(name),
        isSameEntry: async (other: FileSystemFileHandle) => other.name === name,
        async createWritable() {
          let pending: Blob;
          return {
            async write(blob: Blob) {
              await write();
              pending = blob;
            },
            async close() {
              await close();
              files.set(name, pending);
            },
            abort,
          };
        },
      };
    },
    async removeEntry(name: string) {
      files.delete(name);
    },
  };
  const picker = vi.fn().mockResolvedValue(folder);
  vi.stubGlobal('showDirectoryPicker', picker);
  return { picker, files, write, close, abort, folder };
}
