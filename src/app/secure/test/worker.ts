import { expect, vi } from 'vitest';
import { CryptoRequest } from '../secure-types';

export class TestWorker extends EventTarget {
  static current: TestWorker;
  jobs: CryptoRequest[] = [];
  transfer: Transferable[] = [];
  terminate = vi.fn();

  constructor() {
    super();
    TestWorker.current = this;
  }

  postMessage(job: CryptoRequest, transfer: Transferable[]): void {
    this.transfer = transfer;
    this.jobs.push(job);
  }

  finish(op: CryptoRequest['op'], result: unknown, failed = false): void {
    const next = this.jobs.shift()!;
    expect(next.op).toBe(op);
    this.dispatchEvent(new MessageEvent('message', { data: { id: next.id, result, failed } }));
  }
}
