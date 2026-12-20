import { Observable } from 'rxjs';
import { CryptoJobs } from './secure-types';

type WorkerResponse<T> = { id: number; failed: true } | { id: number; failed?: false; result: T };

export class SecureWorker {

  private readonly worker = new Worker(new URL('./secure.worker', import.meta.url), {
    type: 'module',
  });

  private nextId = 0;

  private crashed = false;

  constructor(private readonly uuid: string) {

    // A module load failure can precede the GET that supplies our first job.
    this.worker.onerror = (event) => {

      event.preventDefault();

      this.crashed = true;
    };
  }

  run<K extends keyof CryptoJobs>(
    op: K,
    data: CryptoJobs[K]['input'],
  ): Observable<CryptoJobs[K]['output']> {

    return new Observable((subscriber) => {

      const id = ++this.nextId;

      const failed = (event?: Event) => {

        event?.preventDefault();

        subscriber.error(new Error('Secure operation failed.'));
      };

      if (this.crashed) {
        failed();

        return;
      }

      const receive = ({
                         data: response,
                       }: MessageEvent<WorkerResponse<CryptoJobs[K]['output']>>) => {

        if (response.id !== id) {
          return;
        }

        if (response.failed) {
          failed();

          return;
        }

        subscriber.next(response.result);
        subscriber.complete();
      };

      this.worker.addEventListener('message', receive);
      this.worker.addEventListener('error', failed);
      this.worker.addEventListener('messageerror', failed);

      subscriber.add(() => {

        this.worker.removeEventListener('message', receive);
        this.worker.removeEventListener('error', failed);
        this.worker.removeEventListener('messageerror', failed);
      });

      const transfer = 'userSecret' in data ? [data.userSecret.buffer] : [];

      this.worker.postMessage({ id, uuid: this.uuid, op, data }, transfer);
    });
  }

  terminate(): void {

    this.worker.terminate();
  }
}
