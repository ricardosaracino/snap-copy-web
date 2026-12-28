import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, DOCUMENT, inject, Signal, signal } from '@angular/core';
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
import { isGrant, isSlug, isTransferId, readFileExpiry, Slug } from '../api/api.models';
import { ReceiveApi } from '../api/receive-api';
import { TransferApi } from '../api/transfer-api';
import { EnvironmentSettings } from '../environment/environment-settings';
import { encryptedSize } from '../secure/secure-types';
import { canUseUploadLink, receiveAccessEnded } from '../transfer/receive-access';
import { TransferExpirySignal } from '../transfer/transfer-expiry-signal';
import { appendTransferBatch, Transfer, transferProgress } from '../transfer/transfer-progress';
import { ManifestStatus, senderSignal } from './sender-signal';
import { sizeLimitMessage, uploadError } from './upload-error';

interface UploadSuccess {
  readonly status: 'uploaded';
  readonly file: File;
  readonly slug: Slug;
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

export type UploadOutcome = UploadSuccess | UploadFailure | UploadRejection;

type UploadLink = 'checking' | 'incomplete' | 'unavailable' | 'active' | null;

interface DeleteOutcome {
  readonly file: File;
  readonly deleted: boolean;
}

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
  readonly uploading: Signal<boolean>;
  readonly paused: Signal<boolean>;
  readonly uploadingFile: Signal<File | null>;
  readonly deleting: Signal<boolean>;
  readonly deletingAll: Signal<boolean>;
  readonly deletingFile: Signal<File | null>;
  readonly progress: Signal<number>;
  readonly results: Signal<readonly UploadSuccess[]>;
  readonly failures: Signal<readonly UploadFailure[]>;
  readonly link: Signal<UploadLink>;

  initialize(userSecret: string): void;

  retryManifest(): void;

  lock(): void;

  filterSelection(files: readonly File[]): Set<File>;

  retryFailed(files: readonly File[]): Observable<UploadOutcome>;

  upload(files: FileList | readonly File[]): Observable<UploadOutcome>;

  cancelUploads(): void;

  resumeUploads(): Observable<UploadOutcome>;

  deleteUploadedFile(file: File): Observable<void>;

  deleteAll(files: readonly File[]): Observable<DeleteOutcome>;

  removePendingFile(file: File): void;
}

interface UploadState {
  readonly deletingFile: File | null;
  readonly transfers: readonly Transfer<File>[];
  readonly results: readonly UploadSuccess[];
  readonly failures: readonly UploadFailure[];
}

/** Create in a component injection context. Selections share one sequential upload queue. */
export function uploadSignal(uuid?: string): UploadSignal {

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

  const uploading = computed(() => !paused() && transfers().some((transfer) => transfer.pending()));

  const active = computed(() => transfers().find((transfer) => transfer.status() === 'active'));

  const deletingFile = computed(() => state().deletingFile);

  const deletingAll = signal(false);

  const deleting = computed(() => deletingAll() || deletingFile() !== null);

  const failures = computed(() => state().failures);

  const failedFiles = computed(() => new Set(failures().map(({ file }) => file)));

  const canRetry = computed(() => !paused() && !deleting() && failures().length > 0);

  const expiry = new TransferExpirySignal(currentUuid, (reason) =>
    reset(
      reason === 'expired'
        ? null
        : 'Could not verify access to the previous transfer. Start a new transfer.',
    ),
  );

  const completedFiles = computed(() => {

    const completed = new Map<File, string | undefined>();

    for (const { file, expiresAt } of results()) {
      completed.set(file, expiresAt);
    }

    return completed;
  });

  const expiredFiles = computed(() => {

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

        if (!isSlug(response.body?.slug)) {
          throw new Error('Invalid upload slug.');
        }

        return {
          status: 'uploaded',
          file: transfer.file,
          slug: response.body.slug,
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
          expiry.watchFile(outcome.expiresAt);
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

  function cancelUploads(): void {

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

    return defer(() => sender.deleteFile(result.slug)).pipe(
      tap(() => {

        state.update((current) => {

          const deletedFiles = new Set<File>();

          const remaining: UploadSuccess[] = [];

          for (const uploaded of current.results) {
            if (uploaded.slug === result.slug) {
              deletedFiles.add(uploaded.file);
            } else {
              remaining.push(uploaded);
            }
          }

          return {
            ...current,
            results: remaining,
            transfers: current.transfers.filter(
              (transfer) => transfer.status() !== 'complete' || !deletedFiles.has(transfer.file),
            ),
          };
        });

        expiry.watchFiles(results());
      }),
    );
  }

  function finishDeletion(): void {

    deletingAll.set(false);

    state.update((current) => ({ ...current, deletingFile: null }));
  }

  function deleteUploadedFile(file: File): Observable<void> {

    return queueOperation<void>((subscriber) => {

      if (uploading() || deleting()) {
        throw new Error('Wait for the current upload or deletion to finish.');
      }

      const result = results().find((uploaded) => uploaded.file === file);

      if (!result?.slug) {
        throw new Error('The uploaded file could not be found.');
      }

      enqueue(subscriber, deleteResult(result), finishDeletion);
    });
  }

  function deleteAll(files: readonly File[]): Observable<DeleteOutcome> {

    return queueOperation<DeleteOutcome>((subscriber) => {

      if (resetting || locked() || uploading() || deleting() || !files.length) {
        subscriber.complete();

        return;
      }

      deletingAll.set(true);

      // Remove rows from the bottom of the visible list.
      const operation = from([...files].reverse()).pipe(
        concatMap((file) => {

          const result = results().find((uploaded) => uploaded.file === file);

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

    if (!transfers().some((transfer) => transfer.pending())) {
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
    cancelUploads,
    resumeUploads,
    deleteUploadedFile,
    deleteAll,
    removePendingFile,
  };
}
