import { computed, signal } from '@angular/core';
import { concatMap, map, Observable, of, tap } from 'rxjs';
import { FileResponse } from '../api/api.models';
import { SecureApi } from '../api/secure-api';
import { CryptoJobs, encodeUserSecret, originalSize, SecureManifest } from './secure-types';
import { SecureWorker } from './secure-worker';

/** A worker belongs to one key prompt and is discarded when the transfer ends. */
export function secureSessionSignal(api: SecureApi, uuid: () => string) {

  const phase = signal<'locked' | 'unlocking' | 'ready'>('locked');

  let worker: SecureWorker | undefined;

  function lock(): void {

    worker?.terminate();

    worker = undefined;

    phase.set('locked');
  }

  function start<T>(
    userSecret: string,
    setup: (worker: SecureWorker, secret: Uint8Array<ArrayBuffer>) => Observable<T>,
  ): Observable<T> {

    return new Observable<T>((subscriber) => {

      if (globalThis.isSecureContext === false || worker) {
        throw new Error('Invalid transfer.');
      }

      const secret = encodeUserSecret(userSecret);

      subscriber.add(() => {

        // The buffer may already have been transferred to the worker.
        if (secret.byteLength) {
          secret.fill(0);
        }
      });

      const current = new SecureWorker(uuid());

      worker = current;

      phase.set('unlocking');

      subscriber.add(() => {

        if (worker === current && phase() === 'unlocking') {
          lock();
        }
      });

      return setup(current, secret)
        .pipe(
          tap(() => {

            if (worker !== current) {
              throw new Error('Locked transfer.');
            }

            phase.set('ready');
          }),
        )
        .subscribe(subscriber);
    });
  }

  function initialize(userSecret: string) {

    return start(userSecret, (current, secret) => current.run('create', { userSecret: secret }));
  }

  function unlock(userSecret: string, snapshot?: SecureManifest) {

    return start(userSecret, (current, secret) =>
      (snapshot ? of(snapshot) : api.getManifest(uuid())).pipe(
        concatMap((manifest) => current.run('unlock', { userSecret: secret, manifest })),
      ),
    );
  }

  function active(): SecureWorker {

    if (!worker || phase() !== 'ready') {
      throw new Error('Locked transfer.');
    }

    return worker;
  }

  function decodeFiles(
    files: FileResponse[],
  ): Observable<(FileResponse & { encryptedName: string })[]> {

    if (!files.length) {
      return of([]);
    }

    const encryptedNames = files.map((file) => file.filename);

    return active()
      .run('names', { encryptedNames })
      .pipe(
        map((names) =>
          files.map((file, index) => ({
            ...file,
            encryptedName: file.filename,
            filename: names[index],
            size: originalSize(file.size),
          })),
        ),
      );
  }

  return {
    locked: computed(() => phase() !== 'ready'),
    unlocking: computed(() => phase() === 'unlocking'),
    initialize,
    unlock,
    lock,
    decodeFiles,
    encrypt: (file: File) => active().run('encrypt', { file }),
    decrypt: (input: CryptoJobs['decrypt']['input']) => active().run('decrypt', input),
  };
}

export type SecureSessionSignal = ReturnType<typeof secureSessionSignal>;
