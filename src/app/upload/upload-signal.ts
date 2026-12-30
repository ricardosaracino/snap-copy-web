import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, DOCUMENT, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import {
  catchError,
  concatMap,
  defer,
  EMPTY,
  from,
  map,
  Observable,
  of,
  retry,
  Subject,
  Subscriber,
  switchMap,
  takeUntil,
  tap,
  timer,
} from 'rxjs';
import { v4 as uuidv4 } from 'uuid';
import { isGrant, isTransferId, readFileExpiry } from '../api/api.models';
import { ReceiveApi } from '../api/receive-api';
import { TransferApi } from '../api/transfer-api';
import { EnvironmentSettings } from '../environment/environment-settings';
import { encryptedSize } from '../secure/secure-types';
import { canUseUploadLink, receiveAccessEnded } from '../transfer/receive-access';
import { TransferExpirySignal } from '../transfer/transfer-expiry-signal';
import { appendTransferBatch, Transfer, transferProgress } from '../transfer/transfer-progress';
import { senderSignal } from './sender-signal';
import { sizeLimitMessage, uploadError } from './upload-error';

interface UploadSuccess {
  readonly status: 'uploaded';
  readonly file: File;
  readonly uuid: string;
  readonly storedName: string;
  readonly expiresAt: string | undefined;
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

export type UploadOutcome =
  (UploadSuccess & { readonly replaced?: File }) | UploadFailure | UploadRejection;

type UploadLink = 'checking' | 'incomplete' | 'unavailable' | 'active' | null;

interface DeleteOutcome {
  readonly file: File;
  readonly deleted: boolean;
}

interface UploadState {
  readonly deletingFile: File | null;
  readonly transfers: readonly Transfer<File>[];
  readonly results: readonly UploadSuccess[];
  readonly failures: readonly UploadFailure[];
}

/** Create in a component injection context. Selections share one sequential upload queue. */
export function uploadSignal(uuid?: string) {

  const api = inject(TransferApi);

  const environment = inject(EnvironmentSettings);

  const receive = inject(ReceiveApi, { optional: true });

  const link = signal<UploadLink>(null);

  const currentUuid = signal(receive ? '' : (uuid ?? uuidv4()));

  const sender = senderSignal(api, currentUuid, !!receive);

  const { secure, unlocking, manifestStatus, retryManifest } = sender;

  const locked = computed(() => !!currentUuid() && sender.locked());

  const error = signal<string | null>(null);

  const cancel = new Subject<void>();

  const interruptUploads = new Subject<void>();

  const paused = signal(false);

  let resetting = false;

  const destroyRef = inject(DestroyRef);

  const queue = new Subject<() => Observable<unknown>>();

  const initialState: UploadState = {
    deletingFile: null,
    transfers: [],
    results: [],
    failures: [],
  };

  const state = signal(initialState);

  const transfers = computed(() => state().transfers);

  const results = computed(() => state().results);

  const hasPending = computed(() => transfers().some((transfer) => transfer.pending()));

  const uploading = computed(() => !paused() && hasPending());

  const active = computed(() => transfers().find((transfer) => transfer.status() === 'active'));

  const deletingFile = computed(() => state().deletingFile);

  const deletingAll = signal(false);

  const deleting = computed(() => deletingAll() || deletingFile() !== null);

  const failures = computed(() => state().failures);

  const failedFiles = computed<ReadonlySet<File>>(
    () => new Set(failures().map(({ file }) => file)),
  );

  const canRetry = computed(() => !paused() && !deleting() && failures().length > 0);

  const expiry = new TransferExpirySignal(currentUuid, (reason) =>
    reset(
      reason === 'expired'
        ? null
        : 'Could not verify access to the previous transfer. Start a new transfer.',
    ),
  );

  const completedFiles = computed<ReadonlyMap<File, string | undefined>>(() => {

    const completed = new Map<File, string | undefined>();

    for (const { file, expiresAt } of results()) {
      completed.set(file, expiresAt);
    }

    return completed;
  });

  const expiredFiles = computed<ReadonlySet<File>>(() => {

    const expired = new Set<File>();

    for (const [file, expiresAt] of completedFiles()) {
      if (expiry.isExpired(expiresAt)) {
        expired.add(file);
      }
    }

    return expired;
  });

  const canShare = computed(
    () =>
      !receive &&
      !uploading() &&
      !deletingAll() &&
      manifestStatus() === 'ready' &&
      results().some(({ file }) => file !== deletingFile() && !expiredFiles().has(file)),
  );

  if (receive) {
    const id = inject(ActivatedRoute).snapshot.paramMap.get('uuid') ?? '';

    const info = inject(Router).currentNavigation()?.extras.info;

    const document = inject(DOCUMENT);

    let token: unknown;

    if (info && typeof info === 'object' && 'writeToken' in info) {
      token = info.writeToken;
      info.writeToken = undefined;
    }

    if (!isTransferId(id) || !isGrant(token)) {
      link.set('incomplete');
    } else if (!canUseUploadLink(document)) {
      link.set('unavailable');
    } else {
      link.set('checking');

      receive
        .check(id, token)
        .pipe(
          switchMap(({ deadline }) => {

            currentUuid.set(id);

            sender.useWriteToken(token);

            link.set('active');

            // The QR code has its own fixed deadline, even if uploads extend file access.
            return timer(new Date(deadline));
          }),
          takeUntil(cancel),
          takeUntilDestroyed(destroyRef),
        )
        .subscribe({
          next: () => reset(),
          error: () => reset(),
        });
    }
  }

  function reset(message: string | null = null): void {

    expiry.reset();

    // Block the next queued operation while the active one is being cancelled.
    resetting = true;

    cancel.next();

    sender.reset();

    state.set(initialState);

    paused.set(false);

    resetting = false;

    error.set(message);

    if (!destroyRef.destroyed) {
      if (receive) {
        link.set('unavailable');
      }

      currentUuid.set(receive ? '' : uuidv4());
    }
  }

  function initialize(userSecret: string): void {

    if (
      !currentUuid() ||
      !secure ||
      destroyRef.destroyed ||
      !locked() ||
      unlocking() ||
      !userSecret
    ) {
      return;
    }

    error.set(null);

    sender
      .initialize(userSecret)
      .pipe(takeUntil(cancel), takeUntilDestroyed(destroyRef))
      .subscribe({
        error: () => {

          const message = 'Could not start Secure Copy. Try entering your key again.';

          if (receive) {
            error.set(message);
          } else {
            reset(message);
          }
        },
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

    paused.set(false);

    state.update((current) => ({
      ...current,
      deletingFile: null,
      transfers: [],
    }));
  });

  // Every queue subscription belongs to this transfer and its owning component.
  function queueOperation<T>(start: (subscriber: Subscriber<T>) => void): Observable<T> {

    return new Observable<T>(start).pipe(takeUntil(cancel), takeUntilDestroyed(destroyRef));
  }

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

        if (!response.body?.uuid) {
          throw new Error('Missing file UUID.');
        }

        return {
          status: 'uploaded',
          file: transfer.file,
          uuid: response.body.uuid,
          storedName: response.body.filename,
          expiresAt: readFileExpiry(response.body.expiresAt),
        };
      }),
      catchError((error: unknown) => {

        if (
          receive &&
          (receiveAccessEnded(error) ||
            (error instanceof HttpErrorResponse && error.status === 409))
        ) {
          reset();

          return EMPTY;
        }

        throw error;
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

  function publish(transfer: Transfer<File>, saved: UploadSuccess): File | undefined {

    // A replacement retires only the previous publication of the same stored name.
    const previous = results().find((entry) => entry.storedName === saved.storedName);

    state.update((current) => ({
      ...current,
      results: previous
        ? [...current.results.filter((entry) => entry !== previous), saved]
        : [...current.results, saved],
      transfers: previous
        ? current.transfers.filter((item) => item === transfer || item.file !== previous.file)
        : current.transfers,
    }));

    if (previous) {
      expiry.watchFiles(results());

      return previous.file;
    }

    expiry.watchFile(saved.expiresAt);

    return undefined;
  }

  function uploadFile(transfer: Transfer<File>): Observable<UploadOutcome> {

    // Settings may have arrived while this file was waiting behind an earlier upload.
    const rejection = preflight(transfer.file);

    const result = rejection ? of<UploadOutcome>(rejection) : requestUpload(transfer);

    return result.pipe(
      map((outcome): UploadOutcome => {

        transfer.status.set(outcome.status === 'uploaded' ? 'complete' : 'failed');

        if (outcome.status === 'uploaded') {
          const replaced = publish(transfer, outcome);

          return replaced ? { ...outcome, replaced } : outcome;
        }

        if (outcome.status === 'rejected') {
          state.update((current) => ({
            ...current,
            transfers: current.transfers.filter((item) => item !== transfer),
          }));
        } else {
          state.update((current) => ({ ...current, failures: [...current.failures, outcome] }));
        }

        return outcome;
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

  function pauseUploads(): void {

    if (!uploading()) {
      return;
    }

    // Pausing the queue leaves the sender session and file deadlines intact.
    paused.set(true);

    active()?.status.set('queued');

    interruptUploads.next();
  }

  function resumeUploads(): Observable<UploadOutcome> {

    return queueOperation<UploadOutcome>((subscriber) => {

      if (!paused() || deleting()) {
        subscriber.complete();

        return;
      }

      paused.set(false);

      enqueueUploads(
        subscriber,
        transfers().filter((transfer) => transfer.pending()),
      );
    });
  }

  function enqueueUploads(
    subscriber: Subscriber<UploadOutcome>,
    batch: readonly Transfer<File>[],
  ): void {

    if (!batch.length || paused()) {
      subscriber.complete();

      return;
    }

    // Interrupting the active batch releases the next selection synchronously.
    const operation = defer(() => (paused() ? EMPTY : from(batch))).pipe(
      concatMap(uploadFile),
      takeUntil(interruptUploads),
    );

    enqueue(subscriber, operation, () => {

      if (paused() || !batch.some((transfer) => transfer.pending())) {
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
  }

  function upload(files: FileList | readonly File[]): Observable<UploadOutcome> {

    const selection = Array.from(files);

    return queueOperation<UploadOutcome>((subscriber) => {

      if (!currentUuid() || resetting || locked()) {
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

      enqueueUploads(subscriber, batch);
    });
  }

  function deleteResult(result: UploadSuccess): Observable<void> {

    state.update((current) => ({ ...current, deletingFile: result.file }));

    return defer(() => sender.deleteFile(result.uuid)).pipe(
      tap(() => {

        state.update((current) => ({
          ...current,
          results: current.results.filter((entry) => entry.uuid !== result.uuid),
          transfers: current.transfers.filter(
            (transfer) => transfer.status() !== 'complete' || transfer.file !== result.file,
          ),
        }));

        expiry.watchFiles(results());
      }),
    );
  }

  function finishDeletion(): void {

    deletingAll.set(false);

    state.update((current) => ({ ...current, deletingFile: null }));
  }

  function deleteUploadedFile(file: File): Observable<void> {

    // A later subscription must never retarget a new upload of the same File.
    const result = results().find((uploaded) => uploaded.file === file);

    return queueOperation<void>((subscriber) => {

      if (uploading() || deleting()) {
        throw new Error('Wait for the current upload or deletion to finish.');
      }

      if (!result || !results().includes(result)) {
        throw new Error('The uploaded file could not be found.');
      }

      enqueue(subscriber, deleteResult(result), finishDeletion);
    });
  }

  function deleteAll(files: readonly File[]): Observable<DeleteOutcome> {

    const targets = new Map(results().map((entry) => [entry.file, entry]));

    return queueOperation<DeleteOutcome>((subscriber) => {

      if (resetting || locked() || uploading() || deleting() || !files.length) {
        subscriber.complete();

        return;
      }

      deletingAll.set(true);

      // Remove rows from the bottom of the visible list.
      const operation = from([...files].reverse()).pipe(
        concatMap((file) => {

          const result = targets.get(file);

          if (result !== results().find((entry) => entry.file === file)) {
            return of({ file, deleted: false });
          }

          if (!result) {
            removePendingFile(file);

            return of({ file, deleted: true });
          }

          return deleteResult(result).pipe(
            map(() => ({ file, deleted: true })),
            catchError(() => of({ file, deleted: false })),
          );
        }),
      );

      enqueue(subscriber, operation, finishDeletion);
    });
  }

  function removePendingFile(file: File): void {

    if (destroyRef.destroyed || uploading()) {
      return;
    }

    state.update((current) => ({
      ...current,
      failures: current.failures.filter((failure) => failure.file !== file),
      transfers: current.transfers.filter(
        (transfer) => transfer.status() === 'complete' || transfer.file !== file,
      ),
    }));

    if (!hasPending()) {
      paused.set(false);
    }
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
    completedFiles,
    expiredFiles,
    lock: () => reset(),
    link: link.asReadonly(),
    initialize,
    uploading,
    paused: paused.asReadonly(),
    uploadingFile: computed(() => active()?.file ?? null),
    deleting,
    deletingAll: deletingAll.asReadonly(),
    deletingFile,
    progress: transferProgress(transfers),
    results,
    failures,
    filterSelection,
    retryFailed,
    upload,
    pauseUploads,
    resumeUploads,
    deleteUploadedFile,
    deleteAll,
    removePendingFile,
  } as const;
}
