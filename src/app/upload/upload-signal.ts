import { computed, DestroyRef, inject, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  catchError,
  concatMap,
  EMPTY,
  from,
  map,
  Observable,
  of,
  retry,
  Subject,
  Subscriber,
  takeUntil,
  tap,
} from 'rxjs';
import { v4 as uuidv4 } from 'uuid';
import { EncodedFilename, isEncodedFilename } from '../api/api.models';
import { TransferApi } from '../api/transfer-api';
import { EnvironmentSettings } from '../environment/environment-settings';
import { encryptedSize } from '../secure/secure-types';
import { appendTransferBatch, Transfer, transferProgress } from '../transfer/transfer-progress';
import { ManifestStatus, senderSignal } from './sender-signal';
import { sizeLimitMessage, uploadError } from './upload-error';
import { uploadExpirySignal } from './upload-expiry-signal';

export interface UploadSuccess {
  readonly status: 'uploaded';
  readonly file: File;
  readonly encFilename: EncodedFilename;
}

interface UploadFailure {
  readonly status: 'failed';
  readonly file: File;
  readonly message?: string;
}

interface UploadRejection {
  readonly status: 'rejected';
  readonly file: File;
  readonly message: string;
}

export type UploadOutcome = UploadSuccess | UploadFailure | UploadRejection;

export interface UploadSignal {
  readonly secure: boolean;
  readonly uuid: Signal<string>;
  readonly locked: Signal<boolean>;
  readonly unlocking: Signal<boolean>;
  readonly error: Signal<string | null>;
  readonly manifestStatus: Signal<ManifestStatus>;
  readonly canShare: Signal<boolean>;
  readonly canRetry: Signal<boolean>;
  readonly failedFiles: Signal<ReadonlySet<File>>;
  readonly completedFiles: Signal<ReadonlyMap<File, string | undefined>>;
  readonly expiredFiles: Signal<ReadonlySet<File>>;
  readonly unverifiedFiles: Signal<ReadonlySet<File>>;
  readonly checkingExpiries: Signal<boolean>;
  readonly uploading: Signal<boolean>;
  readonly uploadingFile: Signal<File | null>;
  readonly deleting: Signal<boolean>;
  readonly deletingFile: Signal<File | null>;
  readonly progress: Signal<number>;
  readonly results: Signal<readonly UploadSuccess[]>;
  readonly failures: Signal<readonly UploadFailure[]>;

  initialize(userSecret: string): void;

  retryManifest(): void;

  lock(): void;

  refreshExpiries(): void;

  filterSelection(files: readonly File[]): Set<File>;

  retryFailed(files: readonly File[]): Observable<UploadOutcome>;

  upload(files: FileList | readonly File[]): Observable<UploadOutcome>;

  deleteUploadedFile(file: File): Observable<void>;

  dismissFailure(file: File): void;
}

interface UploadState {
  readonly deletingFile: File | null;
  readonly transfers: readonly Transfer<File>[];
  readonly results: readonly UploadSuccess[];
  readonly failures: readonly UploadFailure[];
}

/** Create in a component injection context. Selections share one sequential upload queue. */
export function uploadSignal(uuid: string): UploadSignal {

  const api = inject(TransferApi);

  const environment = inject(EnvironmentSettings);

  const currentUuid = signal(uuid);

  const sender = senderSignal(api, currentUuid);

  const { secure, locked, unlocking, manifestStatus, retryManifest } = sender;

  const error = signal<string | null>(null);

  const cancel = new Subject<void>();

  let resetting = false;

  const destroyRef = inject(DestroyRef);

  const queue = new Subject<() => Observable<unknown>>();

  const state = signal<UploadState>({
    deletingFile: null,
    transfers: [],
    results: [],
    failures: [],
  });

  const transfers = computed(() => state().transfers);

  const results = computed(() => state().results);

  const uploading = computed(() => transfers().some((transfer) => transfer.pending()));

  const deletingFile = computed(() => state().deletingFile);

  const deleting = computed(() => deletingFile() !== null);

  const failures = computed(() => state().failures);

  const failedFiles = computed(() => new Set(failures().map(({ file }) => file)));

  const canRetry = computed(() => !deleting() && failures().length > 0);

  const expiry = uploadExpirySignal(api, currentUuid, results, cancel, (reason) =>
    reset(
      reason === 'expired'
        ? null
        : 'Could not verify access to the previous transfer. Start a new transfer.',
    ),
  );

  const canShare = computed(
    () =>
      manifestStatus() === 'ready' &&
      results().some(
        ({ file }) =>
          file !== deletingFile() &&
          expiry.completedFiles().get(file) &&
          !expiry.expiredFiles().has(file),
      ),
  );

  function reset(message: string | null = null): void {

    expiry.reset();

    // Block the next queued operation while the active one is being cancelled.
    resetting = true;

    cancel.next();

    sender.reset();

    state.set({ deletingFile: null, transfers: [], results: [], failures: [] });

    resetting = false;

    error.set(message);

    if (!destroyRef.destroyed) {
      currentUuid.set(uuidv4());
    }
  }

  function initialize(userSecret: string): void {

    if (!secure || destroyRef.destroyed || !locked() || unlocking() || !userSecret) {
      return;
    }

    error.set(null);

    sender
      .initialize(userSecret)
      .pipe(takeUntil(cancel), takeUntilDestroyed(destroyRef))
      .subscribe({
        error: () => reset('Could not start Secure Copy. Try entering your key again.'),
      });
  }

  // Disconnect the queue before releasing a pending grant. An empty grant would trigger a retry.
  queue
    .pipe(
      concatMap((start) => start()),
      takeUntilDestroyed(destroyRef),
    )
    .subscribe();

  // Clear state before cancellation completes the callers' subscriptions.
  destroyRef.onDestroy(() => {

    if (secure) {
      reset();

      return;
    }

    sender.reset();

    state.update((current) => ({
      ...current,
      deletingFile: null,
      transfers: [],
    }));
  });

  function enqueue<T>(
    subscriber: Subscriber<T>,
    operation: Observable<T>,
    cleanup: () => void,
  ): void {

    const cancelled = new Subject<void>();

    subscriber.add(() => {

      cleanup();

      cancelled.next();
      cancelled.complete();
    });

    queue.next(() => {

      if (subscriber.closed || resetting || locked()) {
        return EMPTY;
      }

      return operation.pipe(
        takeUntil(cancelled),
        tap({
          next: (value) => subscriber.next(value),
          error: (error: unknown) => subscriber.error(error),
          complete: () => subscriber.complete(),
        }),
        // Errors belong to this caller; subsequent queued operations can still run.
        catchError(() => EMPTY),
      );
    });
  }

  // Only skip files that cannot fit on their own. The API knows the live transfer and storage usage.
  function preflight(file: File): UploadRejection | undefined {

    const settings = environment.current();

    if (!settings) {
      return;
    }

    if (file.size > settings.maxFileBytes) {
      return { status: 'rejected', file, message: sizeLimitMessage('FILE_TOO_LARGE', settings) };
    }

    const storedBytes = secure ? encryptedSize(file.size) : file.size;

    if (storedBytes > settings.maxTransferBytes) {
      return {
        status: 'rejected',
        file,
        message: sizeLimitMessage('TRANSFER_TOO_LARGE', settings),
      };
    }

    return undefined;
  }

  function requestUpload(transfer: Transfer<File>): Observable<UploadOutcome> {

    return transfer.request(sender.upload).pipe(
      map((response): UploadOutcome => {

        if (!isEncodedFilename(response.body?.encFilename)) {
          throw new Error('Invalid upload file token.');
        }

        return {
          status: 'uploaded',
          file: transfer.file,
          encFilename: response.body.encFilename,
        };
      }),
      retry({
        count: 1,
        delay: (error: unknown) => {

          if (uploadError(error).status === 'rejected') {
            throw error;
          }

          return of(null);
        },
      }),
      catchError((error: unknown) =>
        of<UploadOutcome>({ file: transfer.file, ...uploadError(error, environment.current()) }),
      ),
    );
  }

  function uploadFile(transfer: Transfer<File>): Observable<UploadOutcome> {

    // Settings may have arrived while this file was waiting behind an earlier upload.
    const rejection = preflight(transfer.file);

    const result = rejection ? of<UploadOutcome>(rejection) : requestUpload(transfer);

    return result.pipe(
      tap((outcome) => {

        transfer.status.set(outcome.status === 'uploaded' ? 'complete' : 'failed');

        state.update((current) => ({
          ...current,
          transfers:
            outcome.status === 'rejected'
              ? current.transfers.filter((item) => item !== transfer)
              : current.transfers,
          results: outcome.status === 'uploaded' ? [...current.results, outcome] : current.results,
          failures: outcome.status === 'failed' ? [...current.failures, outcome] : current.failures,
        }));

        if (outcome.status === 'uploaded') {
          expiry.refreshExpiries();
        }
      }),
    );
  }

  // Apply the UI's filename rule only to selections. Programmatic uploads can replace files.
  function filterSelection(files: readonly File[]): Set<File> {

    const names = new Set(results().map(({ file }) => file.name));

    const accepted = new Set<File>();

    for (const file of files) {
      if (!names.has(file.name)) {
        accepted.add(file);
        names.add(file.name);
      }
    }

    return accepted;
  }

  function retryFailed(files: readonly File[]): Observable<UploadOutcome> {

    return canRetry() ? upload(files.filter((file) => failedFiles().has(file))) : EMPTY;
  }

  function upload(files: FileList | readonly File[]): Observable<UploadOutcome> {

    const selection = Array.from(files);

    return new Observable<UploadOutcome>((subscriber) => {

      if (resetting || locked()) {
        subscriber.complete();

        return;
      }

      const accepted = new Set(selection);

      for (const transfer of transfers()) {
        if (transfer.pending()) {
          accepted.delete(transfer.file);
        }
      }

      if (accepted.size === 0) {
        subscriber.complete();

        return;
      }

      error.set(null);

      const batch: Transfer<File>[] = [];

      for (const file of accepted) {
        const rejection = preflight(file);

        if (rejection) {
          subscriber.next(rejection);

          if (subscriber.closed) {
            return;
          }
        } else {
          batch.push(new Transfer(file));
        }
      }

      state.update((current) => ({
        ...current,
        failures: current.failures.filter((failure) => !accepted.has(failure.file)),
        transfers: appendTransferBatch(current.transfers, batch, (file) => accepted.has(file)),
      }));

      if (!batch.length) {
        subscriber.complete();

        return;
      }

      enqueue(subscriber, from(batch).pipe(concatMap(uploadFile)), () => {

        if (!batch.some((transfer) => transfer.pending())) {
          return;
        }

        const cancelled = new Set(batch);

        state.update((current) => ({
          ...current,
          transfers: current.transfers.filter(
            (transfer) => !transfer.pending() || !cancelled.has(transfer),
          ),
        }));
      });
    }).pipe(takeUntil(cancel), takeUntilDestroyed(destroyRef));
  }

  function deleteUploadedFile(file: File): Observable<void> {

    return new Observable<void>((subscriber) => {

      if (uploading() || deleting()) {
        throw new Error('Wait for the current upload or deletion to finish.');
      }

      const result = results().find((uploaded) => uploaded.file === file);

      if (!result?.encFilename) {
        throw new Error('The uploaded file could not be found.');
      }

      const deletion = sender.deleteFile(result.encFilename);

      state.update((current) => ({ ...current, deletingFile: file }));

      enqueue(
        subscriber,
        deletion.pipe(
          tap(() => {

            state.update((current) => {

              const deletedFiles = new Set<File>();

              const remaining: UploadSuccess[] = [];

              for (const uploaded of current.results) {
                if (uploaded.encFilename === result.encFilename) {
                  deletedFiles.add(uploaded.file);
                } else {
                  remaining.push(uploaded);
                }
              }

              return {
                ...current,
                results: remaining,
                transfers: current.transfers.filter(
                  (transfer) =>
                    transfer.status() !== 'complete' || !deletedFiles.has(transfer.file),
                ),
              };
            });
          }),
        ),
        () => state.update((current) => ({ ...current, deletingFile: null })),
      );
    }).pipe(takeUntil(cancel), takeUntilDestroyed(destroyRef));
  }

  function dismissFailure(file: File): void {

    if (destroyRef.destroyed || uploading()) {
      return;
    }

    state.update((current) => ({
      ...current,
      failures: current.failures.filter((failure) => failure.file !== file),
      transfers: current.transfers.filter(
        (transfer) => transfer.status() !== 'failed' || transfer.file !== file,
      ),
    }));
  }

  return {
    secure,
    uuid: currentUuid.asReadonly(),
    locked,
    unlocking,
    error: error.asReadonly(),
    manifestStatus,
    retryManifest,
    canShare,
    canRetry,
    failedFiles,
    completedFiles: expiry.completedFiles,
    expiredFiles: expiry.expiredFiles,
    unverifiedFiles: expiry.unverifiedFiles,
    checkingExpiries: expiry.checkingExpiries,
    refreshExpiries: expiry.refreshExpiries,
    lock: () => reset(),
    initialize,
    uploading,
    uploadingFile: computed(
      () => transfers().find((transfer) => transfer.status() === 'active')?.file ?? null,
    ),
    deleting,
    deletingFile,
    progress: transferProgress(transfers),
    results,
    failures,
    filterSelection,
    retryFailed,
    upload,
    deleteUploadedFile,
    dismissFailure,
  };
}
