import { HttpErrorResponse } from '@angular/common/http';
import {
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  InjectionToken,
  Injector,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import {
  catchError,
  concatMap,
  EMPTY,
  filter,
  from,
  map,
  Observable,
  of,
  retry,
  Subject,
  Subscriber,
  switchMap,
  takeUntil,
  takeWhile,
  tap,
  timer,
} from 'rxjs';
import { v4 as uuidv4 } from 'uuid';
import { isGrant, isTransferId, readFileExpiry, SenderStatus } from '../api/api.models';
import { ReceiveApi } from '../api/receive-api';
import { TransferApi } from '../api/transfer-api';
import { EnvironmentSettings } from '../environment/environment-settings';
import { filePreviews, FileThumbnails, SecurePreview } from '../files/file-previews';
import { encryptedSize } from '../secure/secure-types';
import { canUseUploadLink, receiveAccessEnded } from '../transfer/receive-access';
import { TransferEvents } from '../transfer/transfer-events';
import { TransferExpirySignal } from '../transfer/transfer-expiry-signal';
import { appendTransferBatch, Transfer, transferProgress } from '../transfer/transfer-progress';
import { senderSignal } from './sender-signal';
import { sizeLimitMessage, uploadError } from './upload-error';

export const NEW_TRANSFER_ID = new InjectionToken<() => string>('NEW_TRANSFER_ID', {
  factory: () => uuidv4,
});

export const uploadTokenPrefix = 'uploadToken=';

// A restored row has metadata only. Only a local File can enter the upload queue.
export type UploadItem = Pick<File, 'name' | 'size' | 'type'> & Partial<FileThumbnails>;

interface UploadSuccess<T extends UploadItem = UploadItem> {
  readonly status: 'uploaded';
  readonly file: T;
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
  (UploadSuccess<File> & { readonly replaced?: UploadItem }) | UploadFailure | UploadRejection;

type UploadLink = 'checking' | 'incomplete' | 'unavailable' | 'active' | null;

interface DeleteOutcome {
  readonly file: UploadItem;
  readonly deleted: boolean;
}

interface UploadState {
  readonly deletingFile: UploadItem | null;
  readonly transfers: readonly Transfer<File>[];
  readonly results: readonly UploadSuccess[];
  readonly failures: readonly UploadFailure[];
}

/** Create in a component injection context. Selections share one sequential upload queue. */
export function uploadSignal(uuid?: string) {

  const api = inject(TransferApi);

  const newTransferId = inject(NEW_TRANSFER_ID);

  const environment = inject(EnvironmentSettings);

  const receive = inject(ReceiveApi, { optional: true });

  const link = signal<UploadLink>(null);

  const route = inject(ActivatedRoute, { optional: true })?.snapshot;

  const document = inject(DOCUMENT);

  const resumeId = receive || uuid ? null : (route?.paramMap?.get('uuid') ?? null);

  const currentUuid = signal(receive ? '' : (resumeId ?? uuid ?? newTransferId()));

  const restoration = signal<'checking' | 'key' | 'retry' | 'unavailable' | null>(null);

  const restored = new Subject<UploadItem[]>();

  let encryptedSnapshot: SenderStatus | undefined;

  const sender = senderSignal(api, currentUuid, !!receive);

  const { secure, manifestStatus, retryManifest } = sender;

  const unlocking = computed(
    () => sender.unlocking() || (restoration() === 'key' && !sender.locked()),
  );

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

  const hasPublishedFiles = computed(() => results().length > 0);

  const hasPending = computed(() => transfers().some((transfer) => transfer.pending()));

  const uploading = computed(() => !paused() && hasPending());

  const active = computed(() => transfers().find((transfer) => transfer.status() === 'active'));

  const deletingFile = computed(() => state().deletingFile);

  const deletingAll = signal(false);

  const deleting = computed(() => deletingAll() || deletingFile() !== null);

  const failures = computed(() => state().failures);

  const failedFiles = computed<ReadonlySet<UploadItem>>(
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

  const previews = filePreviews(currentUuid, expiry, cancel, queue, sender.decryptPreview);

  const completedFiles = computed<ReadonlyMap<UploadItem, string | undefined>>(() => {

    const completed = new Map<UploadItem, string | undefined>();

    for (const { file, expiresAt } of results()) {
      completed.set(file, expiresAt);
    }

    return completed;
  });

  const expiredFiles = computed<ReadonlySet<UploadItem>>(() => {

    const expired = new Set<UploadItem>();

    for (const [file, expiresAt] of completedFiles()) {
      if (expiry.isExpired(expiresAt)) {
        expired.add(file);
      }
    }

    return expired;
  });

  const injector = inject(Injector);

  const transferred = signal<ReadonlySet<string>>(new Set());

  const burned = signal(0);

  const burnedFiles = new Subject<ReadonlySet<UploadItem>>();

  const burn = signal<ReadonlySet<UploadItem>>(new Set());

  const changingAllBurn = signal(false);

  const pendingBurn = signal<ReadonlySet<UploadItem>>(new Set());

  const deliveryError = signal<string | null>(null);

  const statusUnavailable = signal(false);

  const statusRevoked = signal(false);

  const deliveredFiles = computed(() => {

    const delivered = new Set<UploadItem>();

    const ids = transferred();

    for (const { file, uuid } of results()) {
      if (ids.has(uuid)) {
        delivered.add(file);
      }
    }

    return delivered;
  });

  // The progress batch resets on the next selection. Published and failed rows outlive it.
  const eligible = computed(() => {

    const files = new Set<UploadItem>();

    for (const { file } of results()) {
      if (!expiredFiles().has(file) && !deliveredFiles().has(file)) {
        files.add(file);
      }
    }

    for (const { file } of failures()) {
      files.add(file);
    }

    for (const entry of transfers()) {
      if (entry.pending()) {
        files.add(entry.file);
      }
    }

    return files;
  });

  const allBurn = computed(() => {

    const files = eligible();

    for (const file of files) {
      if (!burn().has(file)) {
        return false;
      }
    }

    return files.size > 0;
  });

  function canBurn(file?: UploadItem) {

    return (
      !!sender.delivery() &&
      !uploading() &&
      !deleting() &&
      !changingAllBurn() &&
      (file ? eligible().has(file) && !pendingBurn().has(file) : eligible().size > 0)
    );
  }

  function discardChoices(files: Iterable<UploadItem>) {

    const current = burn();

    let next: Set<UploadItem> | undefined;

    for (const file of files) {
      if (current.has(file)) {
        next ??= new Set(current);
        next.delete(file);
      }
    }

    if (next) {
      burn.set(next);
    }
  }

  function toggleBurn(file?: UploadItem) {

    if (!canBurn(file)) {
      return;
    }

    const selected = file ? new Set([file]) : eligible();

    const enabled = file ? !burn().has(file) : !allBurn();

    const ids = results()
      .filter((item) => selected.has(item.file))
      .map((item) => item.uuid);

    if (file) {
      pendingBurn.update((current) => new Set(current).add(file));
    } else {
      changingAllBurn.set(true);
    }

    deliveryError.set(null);

    const update = ids.length ? sender.setBurn(ids, enabled) : of(undefined);

    // Keep edits ordered with Burn all, replacements and deletions without locking other rows.
    queueOperation<void>((subscriber) => {

      enqueue(subscriber, update, () => {

        if (file) {
          pendingBurn.update((current) => {

            const next = new Set(current);

            next.delete(file);

            return next;
          });
        } else {
          changingAllBurn.set(false);
        }
      });
    }).subscribe({
      next: () => {

        const next = new Set(burn());

        for (const item of selected) {
          if (enabled && eligible().has(item)) {
            next.add(item);
          } else {
            next.delete(item);
          }
        }

        burn.set(next);
      },
      error: () =>
        deliveryError.set('Could not change burn settings. A download may already be in progress.'),
    });
  }

  function removePublished(ids: ReadonlySet<string>) {

    const files = new Set<UploadItem>();

    for (const { uuid, file } of results()) {
      if (ids.has(uuid)) {
        files.add(file);
      }
    }

    if (!files.size) {
      return;
    }

    state.update((current) => ({
      ...current,
      results: current.results.filter((row) => !ids.has(row.uuid)),
      transfers: current.transfers.filter(
        (row) => !files.has(row.file) || row.status() !== 'complete',
      ),
    }));

    discardChoices(files);

    previews.update(ids);

    expiry.watchFiles(results());

    return files;
  }

  function applyReceipts(snapshot: SenderStatus) {

    statusUnavailable.set(false);

    statusRevoked.set(false);

    const consumed = new Set<string>();

    const delivered = new Set<string>();

    for (const { uuid, burned } of snapshot.receipts) {
      delivered.add(uuid);

      if (burned) {
        consumed.add(uuid);
      }
    }

    transferred.set(delivered);

    burned.set(consumed.size);

    if (consumed.size) {
      const files = removePublished(consumed);

      if (files) {
        burnedFiles.next(files);
      }
    }
  }

  function restoreRows(snapshot: SenderStatus, key?: string) {

    return sender.restoreFiles(snapshot, key).pipe(
      tap((files) => {

        const selected = new Set<UploadItem>();

        const pending: SecurePreview[] = [];

        const rows = files.map((entry, index): UploadSuccess => {

          const storedName = snapshot.files[index].filename;

          const { expiresAt, ...thumbnails } = previews.prepare(entry, pending, storedName);

          const file = { name: entry.filename, size: entry.size, type: '', ...thumbnails };

          if (entry.burn) {
            selected.add(file);
          }

          return {
            status: 'uploaded',
            file,
            uuid: entry.uuid,
            storedName,
            expiresAt,
          };
        });

        encryptedSnapshot = undefined;

        state.set({ ...initialState, results: rows });

        burn.set(selected);

        expiry.watchFiles(rows);

        previews.update([], pending);

        applyReceipts(snapshot);

        restored.next(results().map((row) => row.file));

        restoration.set(null);
      }),
    );
  }

  function restore(): void {

    const fragment = route?.fragment;

    const token = fragment?.startsWith(uploadTokenPrefix)
      ? fragment.slice(uploadTokenPrefix.length)
      : null;

    if (!isTransferId(resumeId) || !isGrant(token) || !canUseUploadLink(document)) {
      restoration.set('unavailable');

      return;
    }

    restoration.set('checking');

    const current = sender.delivery();

    // A failed snapshot request can be retried without spending the one-use token twice.
    const access = current ? of(current) : sender.recover(token);

    access
      .pipe(
        switchMap(({ receiptToken }) => api.senderStatus(resumeId, receiptToken)),
        switchMap((snapshot) => {

          if (!secure) {
            return restoreRows(snapshot);
          }

          if (!snapshot.manifest) {
            throw new Error('Missing encryption details.');
          }

          encryptedSnapshot = snapshot;

          restoration.set('key');

          return EMPTY;
        }),
        takeUntil(cancel),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe({
        error: (failure: unknown) => {

          if (receiveAccessEnded(failure)) {
            statusRevoked.set(true);
            restoration.set('unavailable');
          } else {
            restoration.set('retry');
          }
        },
      });
  }

  effect((onCleanup) => {

    const grant = sender.delivery();

    // A QR sender has a grant before the first upload. A managed link also needs revocation events.
    if (!grant || restoration() || (receive && !hasPublishedFiles())) {
      return;
    }

    const id = currentUuid();

    const events = injector.get(TransferEvents);

    // Keep one request in flight and at most one follow-up for changes during that request.
    let queued = false;

    const updates = events
      .refreshes({
        kind: 'receipt',
        mode: secure ? 'secure' : 'standard',
        id,
        receiptToken: grant.receiptToken,
      })
      .pipe(
        filter(() => !queued),
        tap(() => {

          queued = true;
        }),
        concatMap(() => {

          queued = false;

          return api.senderStatus(id, grant.receiptToken).pipe(
            catchError((failure: unknown) => {

              statusUnavailable.set(true);

              if (receiveAccessEnded(failure)) {
                throw failure;
              }

              return EMPTY;
            }),
          );
        }),
        takeUntil(cancel),
      )
      .subscribe({
        next: (snapshot) => {

          if (currentUuid() === id) {
            applyReceipts(snapshot);
          }
        },
        error: () => statusRevoked.set(true),
      });

    onCleanup(() => updates.unsubscribe());
  });

  const canShare = computed(
    () =>
      !receive &&
      !uploading() &&
      !deletingAll() &&
      !changingAllBurn() &&
      manifestStatus() === 'ready' &&
      results().some(({ file }) => file !== deletingFile() && !expiredFiles().has(file)),
  );

  if (resumeId !== null) {
    restore();
  } else if (receive) {
    const id = route?.paramMap.get('uuid') ?? '';

    const info = inject(Router).currentNavigation()?.extras.info;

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
          switchMap(({ deadline, receiptToken }) => {

            currentUuid.set(id);

            sender.useReceiveGrant(token, receiptToken);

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

    previews.clear();

    cancel.next();

    sender.reset();

    encryptedSnapshot = undefined;

    restoration.set(null);

    state.set(initialState);

    statusUnavailable.set(false);

    statusRevoked.set(false);

    deliveryError.set(null);

    burn.set(new Set());

    burned.set(0);

    transferred.set(new Set());

    paused.set(false);

    resetting = false;

    error.set(message);

    if (!destroyRef.destroyed) {
      if (receive) {
        link.set('unavailable');
      }

      currentUuid.set(receive ? '' : newTransferId());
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

    if (encryptedSnapshot) {
      restoreRows(encryptedSnapshot, userSecret)
        .pipe(takeUntil(cancel), takeUntilDestroyed(destroyRef))
        .subscribe({
          error: () =>
            error.set('Could not unlock the files. Check the original key and try again.'),
        });

      return;
    }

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

    return transfer
      .request((file) => sender.upload(file, burn().has(file)))
      .pipe(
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

  function publish(transfer: Transfer<File>, saved: UploadSuccess): UploadItem | undefined {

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
      previews.update([previous.uuid]);
      expiry.watchFiles(results());

      if (previous.file !== saved.file) {
        discardChoices([previous.file]);
      }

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
          discardChoices([outcome.file]);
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
    const operation = from(batch).pipe(
      takeWhile(() => !paused()),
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

      if (!currentUuid() || resetting || locked() || restoration()) {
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

    return of(result.uuid).pipe(
      concatMap(sender.deleteFile),
      tap(() => removePublished(new Set([result.uuid]))),
    );
  }

  function finishDeletion(): void {

    deletingAll.set(false);

    state.update((current) => ({ ...current, deletingFile: null }));
  }

  function deleteUploadedFile(file: UploadItem): Observable<void> {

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

  function deleteAll(files: readonly UploadItem[]): Observable<DeleteOutcome> {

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

  function removePendingFile(file: UploadItem): void {

    if (destroyRef.destroyed || uploading()) {
      return;
    }

    discardChoices([file]);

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
    restoration: restoration.asReadonly(),
    restored: restored.asObservable(),
    retryRestore: () => {

      if (restoration() === 'retry') {
        restore();
      }
    },
    delivery: sender.delivery,
    statusRevoked: statusRevoked.asReadonly(),
    transferred: computed(() => deliveredFiles().size + burned()),
    burned: burned.asReadonly(),
    deliveredFiles,
    burnedFiles: burnedFiles.asObservable(),
    burn: burn.asReadonly(),
    changingAllBurn: changingAllBurn.asReadonly(),
    deliveryError: computed(
      () => deliveryError() ?? (statusUnavailable() ? 'Sender status is unavailable.' : null),
    ),
    canBurn,
    toggleBurn,
    allBurn,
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
