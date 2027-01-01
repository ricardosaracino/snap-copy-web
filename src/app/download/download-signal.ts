import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import {
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injector,
  Signal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  catchError,
  concatMap,
  EMPTY,
  finalize,
  from,
  map,
  mergeMap,
  Observable,
  of,
  repeat,
  retry,
  Subject,
  takeUntil,
  tap,
  timer,
} from 'rxjs';
import { DeliveryClaim, FileResponse } from '../api/api.models';
import { SecureApi } from '../api/secure-api';
import { readDownloadClaim, TransferApi } from '../api/transfer-api';
import { filePreviews, FileThumbnails, SecurePreview } from '../files/file-previews';
import { secureSessionSignal } from '../secure/secure-session-signal';
import { encryptedSize, SecureFile } from '../secure/secure-types';
import { fileRemovalSignal } from '../transfer/file-removal-signal';
import { TransferEvents } from '../transfer/transfer-events';
import { TransferExpirySignal } from '../transfer/transfer-expiry-signal';
import {
  appendTransferBatch,
  isInProgress,
  Transfer,
  transferProgress,
  TransferState,
} from '../transfer/transfer-progress';
import { attachmentFilename, BrowserDownloadProvider } from './browser-download';

const PARALLEL_DOWNLOADS = 3;

// Browser downloads have no close event. Allow for a write crossing a second boundary.
const WRITE_GRACE_MS = 250;

export type DownloadMode = 'async' | 'sequential';

export type DownloadAction = DownloadMode | 'retry';

type DownloadFile = FileResponse & { encryptedName?: string };

interface DownloadItem
  extends FileThumbnails, Omit<DownloadFile, 'expiresAt' | 'thumbnailUrl' | 'thumbnailLargeUrl'> {
  readonly expiresAt: string | undefined;

  readonly selected: boolean;
  readonly expired: boolean;
  readonly status: Signal<TransferState>;
}

// Unrequested rows can share one immutable signal until a batch assigns their own.
const idle = signal<TransferState>('idle').asReadonly();

const noThumbnail = signal(null).asReadonly();

const downloadErrors = {
  expired: 'This transfer has expired.',
  unverified: 'Could not verify access to this transfer. Try again.',
  unlock: 'Could not unlock these files. Check your transfer key and whether the link has expired.',
  listing: 'Could not load the file list.',
};

interface DownloadState {
  readonly files: readonly DownloadItem[];
  readonly transfers: readonly Transfer<DownloadItem>[];
  readonly loading: boolean;
  readonly error: keyof typeof downloadErrors | null;
}

/** Create in a component injection context. Reset when the router reuses this page for a new link. */
export function downloadSignal(initialUuid: string) {

  const api = inject(TransferApi);

  const uuid = signal(initialUuid);

  const secure = api instanceof SecureApi ? secureSessionSignal(api, uuid) : null;

  const locked = computed(() => !!uuid() && !!secure?.locked());

  const cancel = new Subject<void>();

  const browser = new BrowserDownloadProvider(inject(DOCUMENT));

  const injector = inject(Injector);

  const receipts = signal(false);

  const refreshPending = signal(false);

  const syncing = signal(false);

  const burning = signal<ReadonlySet<string>>(new Set());

  const burned = signal(0);

  const confirmationError = signal(false);

  const batchAction = signal<DownloadAction | null>(null);

  let retryMode: DownloadMode = 'async';

  let nextSaveAt = 0;

  const destroyRef = inject(DestroyRef);

  // Batches and secure previews take turns. Only parallel batches fetch multiple files at once.
  const queue = new Subject<() => Observable<unknown>>();

  queue
    .pipe(
      concatMap((start) => start()),
      takeUntil(cancel),
      repeat(),
      takeUntilDestroyed(destroyRef),
    )
    .subscribe();

  const initialState: DownloadState = {
    files: [],
    transfers: [],
    loading: false,
    error: null,
  };

  const state = signal(initialState);

  const expiry = new TransferExpirySignal(uuid, reset);

  const previews = filePreviews(uuid, expiry, cancel, queue, secure?.decrypt);

  const transfers = computed(() => state().transfers);

  const loadedFiles = computed(() => state().files);

  const listing = computed(() => {

    const rows = loadedFiles();

    let expiredRows: DownloadItem[] | undefined;
    let selected = 0;
    let downloaded = 0;
    let failed = 0;
    let expired = 0;
    let queued = false;

    for (let index = 0; index < rows.length; index++) {
      const file = rows[index];

      const status = file.status();

      queued ||= isInProgress(status);

      if (expiry.isExpired(file.expiresAt)) {
        // Keep the original list when all files are available.
        expiredRows ??= [...rows];
        expiredRows[index] = { ...file, expired: true, selected: false };
        expired++;
      } else if (file.selected) {
        selected++;
        downloaded += Number(status === 'complete');
        failed += Number(status === 'failed');
      }
    }

    return { files: expiredRows ?? rows, selected, downloaded, failed, expired, queued };
  });

  const files = computed(() => listing().files);

  const removals = fileRemovalSignal(files, (file) => file.filename, removalMetadata);

  const queuing = computed(() => listing().queued);

  const canLoad = computed(() => !!uuid() && !state().loading && !syncing() && !queuing());

  const canRefresh = computed(() => canLoad() && !locked() && state().error !== 'expired');

  const canDownloadAll = computed(() => !state().loading && !queuing() && listing().selected > 0);

  const confirmDownloadAll = computed(() => {

    const { selected, downloaded, failed } = listing();

    return selected > 0 && (downloaded === selected || failed === selected);
  });

  const canRetry = computed(() => canDownloadAll() && listing().failed > 0);

  // Reconcile the newest listing once the active batch is idle.
  effect((onCleanup) => {

    if (!receipts()) {
      return;
    }

    const events = injector.get(TransferEvents);

    const watch = events
      .refreshes({ kind: 'transfer', id: uuid(), mode: secure ? 'secure' : 'standard' })
      .subscribe(() => refreshPending.set(true));

    onCleanup(() => watch.unsubscribe());
  });

  effect(() => {

    if (refreshPending() && canRefresh()) {
      refreshPending.set(false);
      loadListing('', 'live');
    }
  });

  function reset(error: DownloadState['error'] = null): void {

    receipts.set(false);

    refreshPending.set(false);

    removals.clear();

    burned.set(0);

    burning.set(new Set());

    confirmationError.set(false);

    expiry.reset();

    previews.clear();

    cancel.next();

    secure?.lock();

    browser.releaseUrls();

    retryMode = 'async';

    state.set({ ...initialState, error });
  }

  destroyRef.onDestroy(() => {

    if (secure) {
      reset();

      return;
    }

    browser.releaseUrls();

    state.update((current) => ({
      ...current,
      files: current.files.map((file) =>
        isInProgress(file.status()) ? { ...file, status: idle } : file,
      ),
      transfers: [],
    }));
  });

  function secureEntry({
    encryptedName,
    size,
  }: Pick<DownloadFile, 'encryptedName' | 'size'>): SecureFile {

    if (!encryptedName) {
      throw new Error('Missing encrypted filename.');
    }

    return { encryptedName, size };
  }

  function newRow(file: DownloadFile, pending: SecurePreview[]): DownloadItem {

    const { uuid, filename, size, burn, encryptedName } = file;

    return {
      uuid,
      filename,
      size,
      burn,
      encryptedName,
      ...previews.prepare(file, pending, encryptedName),
      selected: true,
      expired: false,
      status: idle,
    };
  }

  function unchanged(row: DownloadItem, file: FileResponse): boolean {

    if (row.expiresAt !== file.expiresAt) {
      return false;
    }

    if (secure) {
      return (
        row.encryptedName === file.filename &&
        encryptedSize(row.size) === file.size &&
        previews.has(file.uuid) === !!file.thumbnailUrl
      );
    }

    return (
      row.size === file.size &&
      row.filename === file.filename &&
      !!row.thumbnailSrc() === !!file.thumbnailUrl &&
      !!row.thumbnailLargeSrc === !!file.thumbnailLargeUrl
    );
  }

  function removalMetadata({ uuid, filename, size, burn, selected }: DownloadItem): DownloadItem {

    return {
      uuid,
      filename,
      size,
      burn,
      selected,
      expired: false,
      expiresAt: undefined,
      status: idle,
      thumbnailSrc: noThumbnail,
      thumbnailLargeSrc: null,
    };
  }

  function reconcile(files: FileResponse[]) {

    const current = loadedFiles();

    // A reconnect can report the same snapshot. Keep its rows, timer and preview queue.
    if (
      current.length === files.length &&
      files.every((file, index) => {

        const row = current[index];

        return row.uuid === file.uuid && row.burn === file.burn && unchanged(row, file);
      })
    ) {
      return of(null);
    }

    const previous = new Map<string, DownloadItem>();

    for (const row of current) {
      previous.set(row.uuid, row);
    }

    // Keep server order. Only added or replaced files need new signals and filename decryption.
    const additions: FileResponse[] = [];

    const replaced: string[] = [];

    const retained = files.map((file) => {

      const row = previous.get(file.uuid);

      if (row) {
        previous.delete(file.uuid);

        if (unchanged(row, file)) {
          return file.burn === row.burn ? row : { ...row, burn: file.burn };
        }

        replaced.push(file.uuid);
      }

      additions.push(file);

      return null;
    });

    const decoded = secure ? secure.decodeFiles(additions) : of(additions);

    return decoded.pipe(
      map((added) => {

        const pending: SecurePreview[] = [];

        let index = 0;

        const rows = retained.map((row) => row ?? newRow(added[index++], pending));

        return { rows, pending, removed: previous, replaced, previousRows: current };
      }),
    );
  }

  function loadListing(userSecret = '', source: 'initial' | 'refresh' | 'live' = 'initial'): void {

    const allowed = locked() && userSecret ? canLoad() : canRefresh();

    if (destroyRef.destroyed || !allowed || (source === 'initial' && files().length > 0)) {
      return;
    }

    const live = source === 'live';

    if (live) {
      syncing.set(true);
    } else {
      state.update((current) => ({ ...current, loading: true, error: null }));
    }

    const access = secure && locked() ? secure.unlock(userSecret) : of(null);

    const request = access.pipe(
      concatMap(() => api.listFiles(uuid())),
      concatMap((response) => {

        receipts.set(response.receipts);

        return reconcile(response.files);
      }),
    );

    request
      .pipe(
        takeUntil(cancel),
        takeUntilDestroyed(destroyRef),
        finalize(() => syncing.set(false)),
      )
      .subscribe({
        next: (changes) => {

          if (!changes) {
            state.update((current) => ({ ...current, loading: false, error: null }));

            return;
          }

          // A download or selection change can start while a live snapshot is in flight.
          if (live && (queuing() || changes.previousRows !== loadedFiles())) {
            refreshPending.set(true);

            return;
          }

          const { rows, pending, removed, replaced } = changes;

          // A listing reports presence, not the cause of a removal. Only a receipt proves a burn.
          if (removed.size) {
            removals.show(
              (file) => removed.has(file.uuid) && expiry.canDownload(file.expiresAt),
              'deleted',
            );
          }

          expiry.watchFiles(rows);

          // Rows retain their result signals. Release the previous batch and its removed files.
          state.set({ ...initialState, files: rows });

          if (secure) {
            previews.update([...removed.keys(), ...replaced], pending);
          }
        },
        error: () => {

          if (locked()) {
            reset('unlock');

            return;
          }

          // Retry a failed listing with the accepted key until the user relocks or access ends.
          state.update((current) => ({
            ...current,
            loading: false,
            error: 'listing',
          }));
        },
      });
  }

  function changeUuid(next: string): void {

    if (next === uuid() || destroyRef.destroyed) {
      return;
    }

    reset();

    uuid.set(next);

    if (!secure) {
      loadListing();
    }
  }

  if (!secure && initialUuid) {
    loadListing();
  }

  function settleTransfer(
    transfer: Transfer<DownloadItem>,
    status: 'complete' | 'failed' | 'expired',
  ): void {

    transfer.status.set(status === 'expired' ? 'idle' : status);

    if (status === 'complete') {
      return;
    }

    state.update((current) => {

      if (status === 'expired') {
        return {
          ...current,
          transfers: current.transfers.filter((item) => item !== transfer),
        };
      }

      // Promote the failed row without changing the order of the running batch.
      const index = current.files.findIndex((file) => file.uuid === transfer.file.uuid);

      if (index <= 0) {
        return current;
      }

      const files = current.files.slice();

      files.unshift(...files.splice(index, 1));

      return { ...current, files };
    });
  }

  function startDownloads(
    matches: (file: DownloadItem) => boolean,
    action: DownloadAction | null,
  ): void {

    if (destroyRef.destroyed || state().loading) {
      return;
    }

    const current = state();

    // Snapshot the visible order and mark the whole batch before a request can finish.
    const batch: Transfer<DownloadItem>[] = [];

    const files = current.files.map((file) => {

      if (
        !file.selected ||
        isInProgress(file.status()) ||
        !matches(file) ||
        !expiry.canDownload(file.expiresAt)
      ) {
        return file;
      }

      const transfer = new Transfer(file);

      batch.push(transfer);

      return { ...file, status: transfer.status.asReadonly() };
    });

    if (!batch.length) {
      return;
    }

    // Only individual downloads can join a running batch.
    const appending = queuing();

    const mode = action === 'retry' ? retryMode : action;

    if (!appending) {
      batchAction.set(action);
      nextSaveAt = 0;
    }

    if (mode) {
      retryMode = mode;
    }

    state.set({
      ...current,
      files,
      transfers: appendTransferBatch(current.transfers, batch, matches),
    });

    queue.next(() => downloadBatch(batch, mode ?? 'sequential'));
  }

  function downloadBatch(
    batch: readonly Transfer<DownloadItem>[],
    mode: DownloadMode,
  ): Observable<void> {

    return from(batch).pipe(
      mergeMap(
        (transfer) => {

          if (!expiry.canDownload(transfer.file.expiresAt)) {
            settleTransfer(transfer, 'expired');

            return EMPTY;
          }

          return downloadFile(transfer, mode);
        },
        mode === 'async' ? PARALLEL_DOWNLOADS : 1,
      ),
    );
  }

  function saveFile(
    mode: DownloadMode,
    blob: Blob,
    filename: string,
    retries: number,
  ): Observable<void> {

    // Explorer can break ties within a second by name. Fetch and decrypt immediately,
    // then wait only if the previous save still occupies this clock second.
    const wait = mode === 'async' ? 0 : nextSaveAt - Date.now();

    if (wait > 0) {
      return timer(wait).pipe(concatMap(() => saveFile(mode, blob, filename, retries)));
    }

    // Reuse decoded bytes for a local failure, but respect a cancelled download.
    const save = browser.save(blob, filename).pipe(
      retry({
        count: retries,
        delay: (error: unknown) => {

          if (error instanceof DOMException && error.name === 'AbortError') {
            throw error;
          }

          return of(null);
        },
      }),
    );

    if (mode === 'async') {
      return save;
    }

    return save.pipe(
      tap(() => {

        const writtenAt = Date.now() + WRITE_GRACE_MS;

        nextSaveAt = writtenAt - (writtenAt % 1_000) + 1_000;
      }),
    );
  }

  function confirmSave(id: string, file: DownloadItem, claim: DeliveryClaim): Observable<void> {

    if (claim.burn) {
      burning.update((current) => new Set(current).add(file.uuid));
    }

    return api.confirm(id, file.uuid, claim.claimToken).pipe(
      retry({
        count: 3,
        delay: (error: unknown, attempt) => {

          if (
            error instanceof HttpErrorResponse &&
            [400, 401, 403, 404, 410].includes(error.status)
          ) {
            throw error;
          }

          return timer(250 * 2 ** (attempt - 1));
        },
      }),
      map((result) => {

        if (result?.burned !== claim.burn) {
          throw new Error('Unconfirmed save.');
        }

        if (result.burned) {
          removals.show((row) => row.uuid === file.uuid, 'burned');
          burned.update((count) => count + 1);
          state.update((current) => ({
            ...current,
            files: current.files.filter((row) => row.uuid !== file.uuid),
            transfers: current.transfers.filter((item) => item.file.uuid !== file.uuid),
          }));
          expiry.watchFiles(loadedFiles());

          if (secure) {
            previews.update([file.uuid]);
          }
        }
      }),
      catchError(() => {

        // The download was already dispatched. Never start it again to retry a receipt.
        confirmationError.set(true);

        refreshPending.set(true);

        return of(undefined);
      }),
      finalize(() => {

        if (claim.burn) {
          burning.update((current) => {

            const next = new Set(current);

            next.delete(file.uuid);

            return next;
          });
        }
      }),
    );
  }

  function downloadFile(transfer: Transfer<DownloadItem>, mode: DownloadMode): Observable<void> {

    let attempts = 0;

    const id = uuid();

    const fileUuid = transfer.file.uuid;

    const claimRequired = receipts();

    let claim: DeliveryClaim | undefined;

    function release() {

      const token = claim?.claimToken;

      claim = undefined;

      if (token) {
        api.release(id, fileUuid, token).subscribe({ error: () => undefined });
      }
    }

    return transfer
      .request((file) => {

        // The file can expire while queued or between download attempts.
        if (!expiry.canDownload(file.expiresAt)) {
          throw new Error('File expired.');
        }

        attempts++;

        if (file.burn && !claimRequired) {
          throw new Error('Burn requires a delivery claim.');
        }

        const download = api.downloadFileEvents(id, file.uuid);

        if (!claimRequired) {
          return download;
        }

        return download.pipe(
          tap((event) => {

            // Capture the token as soon as headers arrive so cancellation can release it.
            if (
              (event.type === HttpEventType.ResponseHeader ||
                event.type === HttpEventType.Response) &&
              event.ok
            ) {
              claim = readDownloadClaim(event.headers);

              if (claim.burn !== file.burn) {
                refreshPending.set(true);

                throw new Error('The burn setting changed. Review the file before saving.');
              }
            }
          }),
        );
      })
      .pipe(
        concatMap(({ body, headers, status }) => {

          if (status !== 200 || !body) {
            throw new Error('Expected a complete download response.');
          }

          const file = transfer.file;

          if (claim && body.size !== (secure ? encryptedSize(file.size) : file.size)) {
            throw new Error('Incomplete file.');
          }

          // The encrypted attachment name must never replace the decrypted display name.
          const filename = secure
            ? file.filename
            : attachmentFilename(headers.get('Content-Disposition'), file.filename);

          const bytes = secure
            ? secure.decrypt({ entry: secureEntry(file), preview: false, bytes: body })
            : of(body);

          return bytes.pipe(map((blob) => ({ blob, filename })));
        }),
        retry({
          count: 1,
          delay: (error: unknown) => {

            if (!claim) {
              if (
                claimRequired &&
                (!(error instanceof HttpErrorResponse) ||
                  (error.status > 0 && error.status < 500 && ![408, 429].includes(error.status)))
              ) {
                throw error;
              }

              return of(null);
            }

            if (claim.burn !== transfer.file.burn) {
              throw error;
            }

            const token = claim.claimToken;

            claim = undefined;

            return api.release(id, fileUuid, token);
          },
        }),
        // Keep one automatic retry per file across transfer, decryption and saving.
        concatMap(({ blob, filename }) => saveFile(mode, blob, filename, attempts === 1 ? 1 : 0)),
        concatMap(() => {

          if (!claim) {
            return of(undefined);
          }

          const saved = claim;

          claim = undefined;

          return confirmSave(id, transfer.file, saved);
        }),
        finalize(release),
        tap(() => {

          settleTransfer(transfer, 'complete');
        }),
        catchError(() => {

          settleTransfer(
            transfer,
            expiry.canDownload(transfer.file.expiresAt) ? 'failed' : 'expired',
          );

          return EMPTY;
        }),
      );
  }

  function setSelected(file: DownloadItem, selected: boolean): void {

    if (
      destroyRef.destroyed ||
      state().loading ||
      queuing() ||
      !expiry.canDownload(file.expiresAt)
    ) {
      return;
    }

    state.update((current) => ({
      ...current,
      files: current.files.map((row) => (row.uuid === file.uuid ? { ...row, selected } : row)),
    }));
  }

  function download(file: DownloadItem): void {

    startDownloads((entry) => entry.uuid === file.uuid, null);
  }

  function downloadAll(
    mode: DownloadMode = 'async',
    selection: 'remaining' | 'repeat' = 'remaining',
  ): void {

    if (canDownloadAll()) {
      startDownloads((file) => file.status() !== 'complete' || selection === 'repeat', mode);
    }
  }

  function retryFailed(): void {

    if (canRetry()) {
      startDownloads((file) => file.status() === 'failed', 'retry');
    }
  }

  return {
    secure: !!secure,
    uuid: uuid.asReadonly(),
    locked,
    unlocking: computed(() => secure?.unlocking() ?? false),
    canRefresh,
    canDownloadAll,
    confirmDownloadAll,
    canRetry,
    load: (userSecret?: string) => loadListing(userSecret),
    refresh: () => loadListing('', 'refresh'),
    changeUuid,
    lock: () => reset(),
    files,
    rows: removals.rows,
    selectedCount: computed(() => listing().selected),
    downloadedCount: computed(() => listing().downloaded),
    burned: burned.asReadonly(),
    burning: burning.asReadonly(),
    receipts: receipts.asReadonly(),
    protectedFiles: computed(() => files().some((file) => file.burn)),
    confirmationError: confirmationError.asReadonly(),
    failedCount: computed(() => listing().failed),
    expiredCount: computed(() => listing().expired),
    loading: computed(() => state().loading),
    queuing,
    activeAction: computed(() => (queuing() ? batchAction() : null)),
    progress: transferProgress(transfers),
    error: computed(() => {

      const { error } = state();

      return error ? downloadErrors[error] : null;
    }),
    setSelected,
    download,
    downloadAll,
    retryFailed,
  } as const;
}

export type DownloadSignal = ReturnType<typeof downloadSignal>;
