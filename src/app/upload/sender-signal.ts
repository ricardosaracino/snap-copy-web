import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { computed, signal } from '@angular/core';
import {
  catchError,
  concatMap,
  map,
  Observable,
  of,
  retry,
  shareReplay,
  Subject,
  takeUntil,
  tap,
} from 'rxjs';
import type {
  DeliveryGrant,
  FileResponse,
  SenderGrant,
  SenderStatus,
  UploadPayload,
} from '../api/api.models';
import { SecureApi } from '../api/secure-api';
import { TransferApi } from '../api/transfer-api';
import { secureSessionSignal } from '../secure/secure-session-signal';
import { SecureManifest } from '../secure/secure-types';

type ManifestStatus = 'pending' | 'ready' | 'failed';

/** Sender credentials and prepared files live only for the current upload page. */
export function senderSignal(api: TransferApi, uuid: () => string, linked = false) {

  const secure = api instanceof SecureApi ? secureSessionSignal(api, uuid) : null;

  const delivery = signal<DeliveryGrant | { receiptToken: string; recoveryToken: null } | null>(
    null,
  );

  const end = new Subject<void>();

  const publication = signal<ManifestStatus>(secure ? 'pending' : 'ready');

  let grant: Observable<string> | undefined;
  let manifest: SecureManifest | undefined;
  let writeToken: string | undefined;
  let staged = new WeakMap<File, UploadPayload>();

  function reset(): void {

    end.next();

    delivery.set(null);

    secure?.lock();

    grant = undefined;

    manifest = undefined;

    writeToken = undefined;

    staged = new WeakMap();

    publication.set(secure ? 'pending' : 'ready');
  }

  function initialize(userSecret: string) {

    if (!secure) {
      throw new Error('Secure mode required.');
    }

    const session = secure;

    return session.initialize(userSecret).pipe(
      tap({
        next: (created) => {

          manifest = created;
        },
        error: () => session.lock(),
      }),
    );
  }

  // Publication is independent of individual file retries and cancellation.
  function publishManifest(): void {

    if (!(api instanceof SecureApi) || !manifest || !writeToken) {
      return;
    }

    publication.set('pending');

    api
      .publishManifest(uuid(), manifest, writeToken)
      .pipe(retry(1), takeUntil(end))
      .subscribe({
        next: () => publication.set('ready'),
        error: () => publication.set('failed'),
      });
  }

  function useReceiveGrant(token: string, receiptToken: string): void {

    if (!linked || writeToken || !uuid()) {
      throw new Error('Unexpected write token.');
    }

    writeToken = token;

    delivery.set({ receiptToken, recoveryToken: null });
  }

  function remember({ receiptToken, recoveryToken }: SenderGrant): void {

    delivery.set({ receiptToken, recoveryToken });
  }

  function recover(recoveryToken: string) {

    return api.recover(uuid(), recoveryToken).pipe(
      tap((credentials) => {

        writeToken = credentials.writeToken;

        grant = of(writeToken);

        remember(credentials);
      }),
      takeUntil(end),
    );
  }

  function restoreFiles(snapshot: SenderStatus, key?: string): Observable<FileResponse[]> {

    if (!secure) {
      return of(snapshot.files);
    }

    if (!key || !snapshot.manifest) {
      throw new Error('Missing encryption details.');
    }

    const session = secure;

    return session.unlock(key, snapshot.manifest).pipe(
      concatMap(() => session.decodeFiles(snapshot.files)),
      tap({
        next: () => publication.set('ready'),
        error: () => session.lock(),
      }),
    );
  }

  function authorize(): Observable<string> {

    if (linked) {
      const token = writeToken;

      if (!token) {
        throw new Error('Missing write token.');
      }

      if (!(api instanceof SecureApi)) {
        return of(token);
      }

      if (!manifest) {
        throw new Error('Missing encryption details.');
      }

      // Two scans can create different keys. Confirm the manifest before sending any ciphertext.
      grant ??= api.publishManifest(uuid(), manifest, token).pipe(
        tap(() => publication.set('ready')),
        map(() => token),
        takeUntil(end),
        shareReplay({ bufferSize: 1, refCount: true }),
      );

      return grant;
    }

    // Cancelling one file must not discard the only copy of the write token.
    grant ??= api.createTransfer(uuid()).pipe(
      tap(remember),
      map((credentials) => credentials.writeToken),
      takeUntil(end),
      shareReplay({ bufferSize: 1, refCount: false }),
    );

    return grant;
  }

  function prepare(file: File): Observable<UploadPayload> {

    if (!secure) {
      return of({ file, filename: file.name });
    }

    // A lost response must not cause a second upload under a new encrypted name.
    const saved = staged.get(file);

    if (saved) {
      return of(saved);
    }

    return secure.encrypt(file).pipe(
      map(({ original, entry, preview }) => ({
        file: original,
        filename: entry.encryptedName,
        thumbnail: preview,
      })),
      tap((payload) => staged.set(file, payload)),
    );
  }

  function upload(file: File, burn = false) {

    return prepare(file).pipe(
      concatMap((payload) =>
        authorize().pipe(
          concatMap((token) => {

            if (!writeToken) {
              writeToken = token;
              publishManifest();
            }

            return api.uploadFileEvents(uuid(), payload, writeToken, burn);
          }),
          tap((event) => {

            if (secure && event.type === HttpEventType.Response) {
              if (event.body?.filename !== payload.filename) {
                throw new Error('Invalid saved filename.');
              }

              staged.delete(file);
            }
          }),
        ),
      ),
    );
  }

  function deleteFile(fileUuid: string): Observable<void> {

    if (!writeToken) {
      throw new Error('Read-only transfer.');
    }

    return api.deleteFile(uuid(), fileUuid, writeToken).pipe(
      catchError((error: unknown) => {

        // A deleted file and an already missing file have the same outcome for the sender.
        if (error instanceof HttpErrorResponse && error.status === 404) {
          return of(undefined);
        }

        throw error;
      }),
    );
  }

  return {
    secure: !!secure,
    locked: computed(() => secure?.locked() ?? false),
    unlocking: computed(() => secure?.unlocking() ?? false),
    useReceiveGrant,
    recover,
    restoreFiles,
    decryptPreview: secure?.decrypt,
    initialize,
    reset,
    upload,
    deleteFile,
    delivery: delivery.asReadonly(),
    setBurn: (ids: string[], enabled: boolean) => {

      if (!writeToken) {
        throw new Error('Read-only transfer.');
      }

      return api.setBurn(uuid(), writeToken, ids, enabled);
    },
    manifestStatus: publication.asReadonly(),
    retryManifest: () => {

      if (publication() === 'failed') {
        publishManifest();
      }
    },
  };
}
