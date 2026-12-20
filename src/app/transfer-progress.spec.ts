import { HttpEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { Subject } from 'rxjs';
import { appendTransferBatch, Transfer, transferProgress } from './transfer-progress';

describe('transferProgress', () => {
  it('replaces only a retried failure during a run and drops the old batch when idle', () => {
    const active = new Transfer({ size: 3, id: 'active' });
    const failed = new Transfer({ size: 4, id: 'retry' });
    const other = new Transfer({ size: 2, id: 'other' });
    const retry = new Transfer({ ...failed.file });
    active.status.set('active');
    failed.status.set('failed');
    other.status.set('failed');
    const current = [active, failed, other];
    const matches = (file: typeof failed.file) => file.id === retry.file.id;

    expect(appendTransferBatch(current, [retry], matches)).toEqual([active, other, retry]);
    active.status.set('complete');
    expect(appendTransferBatch(current, [retry], matches)).toEqual([retry]);
  });

  it('balances a 90 MB file with ten 1 MB files throughout the run', () => {
    const large = new Transfer({ size: 90_000_000 });
    const small = Array.from({ length: 10 }, () => new Transfer({ size: 1_000_000 }));
    const progress = transferProgress(() => [large, ...small]);
    const events = new Subject<HttpEvent<Blob>>();
    large.request(() => events).subscribe(() => large.status.set('complete'));

    expect(progress()).toBe(0);
    events.next({ type: HttpEventType.UploadProgress, loaded: 45_000_000 });
    expect(progress()).toBe(25);
    events.next(new HttpResponse({ body: new Blob() }));

    const afterEachFile = [progress()];
    for (const file of small) {
      file.status.set('complete');
      afterEachFile.push(progress());
    }
    expect(afterEachFile).toEqual([50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100]);
  });

  it('reuses the queue weights between byte events and waits for the final response', () => {
    const first = new Transfer({ size: 300 });
    const last = new Transfer({ size: 100 });
    const queue = vi.fn(() => [first, last]);
    const progress = transferProgress(queue);
    const events = new Subject<HttpEvent<Blob>>();
    first.status.set('complete');
    last.request(() => events).subscribe(() => last.status.set('complete'));

    expect(progress()).toBe(63);
    events.next({ type: HttpEventType.DownloadProgress, loaded: 40 });
    expect(progress()).toBe(78);
    events.next({ type: HttpEventType.DownloadProgress, loaded: 100 });
    expect(progress()).toBe(99);
    expect(queue).toHaveBeenCalledOnce();

    events.next(new HttpResponse({ body: new Blob() }));
    expect(progress()).toBe(100);
  });
});
