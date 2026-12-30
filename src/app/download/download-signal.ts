import { computed, DestroyRef, inject, Signal, signal, WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  catchError,
  concatAll,
  concatMap,
  defer,
  EMPTY,
  filter,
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
import { FileResponse, readFileExpiry } from '../api/api.models';
import { SecureApi } from '../api/secure-api';
import { StandardApi } from '../api/standard-api';
import { TransferApi } from '../api/transfer-api';
import { SecureSessionSignal, secureSessionSignal } from '../secure/secure-session-signal';
import { encryptedSize, SecureFile } from '../secure/secure-types';
import { TransferExpirySignal } from '../transfer/transfer-expiry-signal';
import {
  appendTransferBatch,
  isInProgress,
  Transfer,
  transferProgress,
  TransferState,
} from '../transfer/transfer-progress';
import {
  attachmentFilename,
  DownloadMode,
  DownloadProvider,
  downloadProviders,
} from './download-provider';

export type DownloadAction = DownloadMode | 'retry';

type DownloadFile = FileResponse & { encryptedName?: string };

interface DownloadItem extends Omit<
  DownloadFile,
  'expiresAt' | 'thumbnailUrl' | 'thumbnailLargeUrl'
> {
  readonly expiresAt: string | undefined;
  readonly thumbnailSrc: Signal<string | null>;
  readonly thumbnailLargeSrc: string | null;
  readonly selected: boolean;
  readonly expired: boolean;
  readonly status: Signal<TransferState>;
}

// Unrequested rows can share one immutable signal until a batch assigns their own.
const idle = signal<TransferState>('idle').asReadonly();

interface SecurePreview {
  readonly fileUuid: string;
  readonly entry: SecureFile;
  readonly expiresAt: string;
  readonly source: WritableSignal<string | null>;
  readonly removed: Subject<void>;
}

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

  const providers = downloadProviders();

  const previews = new Map<string, SecurePreview>();

  const batchAction = signal<DownloadAction | null>(null);

  let retryMode: DownloadMode = 'async';

  const choosing = signal(false);

  const folderError = signal<string | null>(null);

  let nextSaveAt = 0;

  const destroyRef = inject(DestroyRef);

  // Batches and secure previews take turns. Each provider limits work within its batch.
  const queue = new Subject<Observable<unknown>>();

  queue.pipe(concatAll(), takeUntil(cancel), repeat(), takeUntilDestroyed(destroyRef)).subscribe();

  const initialState: DownloadState = {
    files: [],
    transfers: [],
    loading: false,
    error: null,
  };

  const state = signal(initialState);

  const expiry = new TransferExpirySignal(uuid, reset);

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

  const queuing = computed(() => choosing() || listing().queued);

  const canLoad = computed(() => !!uuid() && !state().loading && !queuing());

  const canRefresh = computed(() => canLoad() && !locked() && state().error !== 'expired');

  const canDownloadAll = computed(() => !state().loading && !queuing() && listing().selected > 0);

  const confirmDownloadAll = computed(() => {

    const { selected, downloaded, failed } = listing();

    return selected > 0 && (downloaded === selected || failed === selected);
  });

  const canRetry = computed(() => canDownloadAll() && listing().failed > 0);

  function reset(error: DownloadState['error'] = null): void {

    expiry.reset();

    previews.clear();

    cancel.next();

    secure?.lock();

    providers.reset();

    retryMode = 'async';

    folderError.set(null);

    state.set({ ...initialState, error });
  }

  destroyRef.onDestroy(() => {

    if (secure) {
      reset();

      return;
    }

    providers.reset();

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

  function showPreview({ source, expiresAt, removed }: SecurePreview, image: Blob): void {

    const url = URL.createObjectURL(image);

    source.set(url);

    expiry
      .whenExpired(expiresAt)
      .pipe(
        takeUntil(removed),
        takeUntil(cancel),
        takeUntilDestroyed(destroyRef),
        finalize(() => {

          source.set(null);

          URL.revokeObjectURL(url);
        }),
      )
      .subscribe();
  }

  function loadPreviews(session: SecureSessionSignal, pending: readonly SecurePreview[]): void {

    let index = 0;

    // Give downloads priority after the active preview. Skip rows removed or replaced while waiting.
    const nextPreview: Observable<Blob> = defer(() => {

      while (index < pending.length) {
        const preview = pending[index++];

        const { fileUuid, entry, expiresAt, removed } = preview;

        if (previews.get(fileUuid) !== preview || !expiry.canDownload(expiresAt)) {
          continue;
        }

        return api.downloadThumbnail(uuid(), fileUuid).pipe(
          concatMap((bytes) => {

            if (!bytes || !expiry.canDownload(expiresAt)) {
              return EMPTY;
            }

            return session.decrypt({
              entry,
              preview: true,
              deadline: expiry.localDeadline(expiresAt),
              bytes,
            });
          }),
          filter(() => expiry.canDownload(expiresAt)),
          takeUntil(expiry.whenExpired(expiresAt)),
          takeUntil(removed),
          tap((image) => showPreview(preview, image)),
          catchError(() => EMPTY),
          tap({ complete: () => queue.next(nextPreview) }),
        );
      }

      return EMPTY;
    });

    queue.next(nextPreview);
  }

  function thumbnail(fileUuid: string, path: string | null, large = false): string | null {

    return path && api instanceof StandardApi ? api.thumbnailUrl(uuid(), fileUuid, large) : null;
  }

  function newRow(
    { thumbnailUrl, thumbnailLargeUrl, ...file }: DownloadFile,
    pending: SecurePreview[],
  ): DownloadItem {

    const expiresAt = readFileExpiry(file.expiresAt);

    const thumbnailSrc = signal(thumbnail(file.uuid, thumbnailUrl));

    if (secure && thumbnailUrl && expiresAt) {
      pending.push({
        fileUuid: file.uuid,
        entry: secureEntry(file),
        expiresAt,
        source: thumbnailSrc,
        removed: new Subject<void>(),
      });
    }

    return {
      ...file,
      expiresAt,
      thumbnailSrc,
      thumbnailLargeSrc: thumbnail(file.uuid, thumbnailLargeUrl, true),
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

  function reconcile(files: FileResponse[]) {

    const current = loadedFiles();

    // A reconnect can report the same snapshot. Keep its rows, timer and preview queue.
    if (
      current.length === files.length &&
      files.every((file, index) => {

        const row = current[index];

        return row.uuid === file.uuid && unchanged(row, file);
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

    const retained = files.map((file) => {

      const row = previous.get(file.uuid);

      if (row && unchanged(row, file)) {
        previous.delete(file.uuid);

        return row;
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

        return { rows, pending, removed: previous.keys() };
      }),
    );
  }

  function updatePreviews(
    session: SecureSessionSignal,
    removed: Iterable<string>,
    pending: SecurePreview[],
  ): void {

    // Mark every removal before cancelling a request can start the next queued preview.
    const cancelled: SecurePreview[] = [];

    for (const fileUuid of removed) {
      const preview = previews.get(fileUuid);

      if (preview) {
        previews.delete(fileUuid);
        cancelled.push(preview);
      }
    }

    for (const preview of cancelled) {
      preview.removed.next();
    }

    if (pending.length) {
      for (const preview of pending) {
        previews.set(preview.fileUuid, preview);
      }

      loadPreviews(session, pending);
    }
  }

  function loadListing(userSecret = '', refresh = false): void {

    const allowed = locked() && userSecret ? canLoad() : canRefresh();

    if (destroyRef.destroyed || !allowed || (!refresh && files().length > 0)) {
      return;
    }

    state.update((current) => ({ ...current, loading: true, error: null }));

    const access = secure && locked() ? secure.unlock(userSecret) : of(null);

    const request = access.pipe(
      concatMap(() => api.listFiles(uuid())),
      concatMap(({ files }) => reconcile(files)),
    );

    request.pipe(takeUntil(cancel), takeUntilDestroyed(destroyRef)).subscribe({
      next: (changes) => {

        if (!changes) {
          state.update((current) => ({ ...current, loading: false }));

          return;
        }

        const { rows, pending, removed } = changes;

        expiry.watchFiles(rows);

        // Rows retain their result signals. Release the previous batch and its removed files.
        state.set({ ...initialState, files: rows });

        if (secure) {
          updatePreviews(secure, removed, pending);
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

    if (destroyRef.destroyed || choosing() || state().loading) {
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
    }

    folderError.set(null);

    choosing.set(true);

    // Open the picker during the click, even if a preview still occupies the queue.
    providers
      .choose(batch.length, mode)
      .pipe(
        takeUntil(cancel),
        takeUntilDestroyed(destroyRef),
        finalize(() => choosing.set(false)),
      )
      .subscribe({
        next: (provider) => {

          if (mode) {
            retryMode = mode;
          }

          if (!appending) {
            nextSaveAt = 0;
          }

          state.set({
            ...current,
            files,
            transfers: appendTransferBatch(current.transfers, batch, matches),
          });

          queue.next(downloadBatch(batch, provider));
        },
        error: (error: unknown) => {

          if (!(error instanceof DOMException && error.name === 'AbortError')) {
            folderError.set('Could not open the folder. Choose another folder or select Download.');
          }
        },
      });
  }

  function downloadBatch(
    batch: readonly Transfer<DownloadItem>[],
    provider: DownloadProvider,
  ): Observable<void> {

    return from(batch).pipe(
      mergeMap((transfer) => {

        if (!expiry.canDownload(transfer.file.expiresAt)) {
          settleTransfer(transfer, 'expired');

          return EMPTY;
        }

        return downloadFile(transfer, provider);
      }, provider.concurrency),
    );
  }

  function saveFile(
    provider: DownloadProvider,
    blob: Blob,
    filename: string,
    retries: number,
  ): Observable<void> {

    const { writeGraceMs } = provider;

    // Explorer can break ties within a second by name. Fetch and decrypt immediately,
    // then wait only if the previous save still occupies this clock second.
    const wait = writeGraceMs === undefined ? 0 : nextSaveAt - Date.now();

    if (wait > 0) {
      return timer(wait).pipe(concatMap(() => saveFile(provider, blob, filename, retries)));
    }

    // A local write failure can reuse the decoded bytes without another HTTP request.
    const save = provider.save(blob, filename).pipe(retry(retries));

    if (writeGraceMs === undefined) {
      return save;
    }

    return save.pipe(
      tap(() => {

        const writtenAt = Date.now() + writeGraceMs;

        nextSaveAt = writtenAt - (writtenAt % 1_000) + 1_000;
      }),
    );
  }

  function downloadFile(
    transfer: Transfer<DownloadItem>,
    provider: DownloadProvider,
  ): Observable<void> {

    let attempts = 0;

    return transfer
      .request((file) => {

        // The file can expire while queued or between download attempts.
        if (!expiry.canDownload(file.expiresAt)) {
          throw new Error('File expired.');
        }

        attempts++;

        return api.downloadFileEvents(uuid(), file.uuid);
      })
      .pipe(
        concatMap(({ body, headers }) => {

          if (!body) {
            throw new Error('The download response has no body.');
          }

          const file = transfer.file;

          // The encrypted attachment name must never replace the decrypted display name.
          const filename = secure
            ? file.filename
            : attachmentFilename(headers.get('Content-Disposition'), file.filename);

          const bytes = secure
            ? secure.decrypt({ entry: secureEntry(file), preview: false, bytes: body })
            : of(body);

          return bytes.pipe(map((blob) => ({ blob, filename })));
        }),
        retry(1),
        // Keep one automatic retry per file across transfer, decryption and saving.
        concatMap(({ blob, filename }) =>
          saveFile(provider, blob, filename, attempts === 1 ? 1 : 0),
        ),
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
    refresh: () => loadListing('', true),
    changeUuid,
    lock: () => reset(),
    files,
    selectedCount: computed(() => listing().selected),
    downloadedCount: computed(() => listing().downloaded),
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
    folderError: folderError.asReadonly(),
    setSelected,
    download,
    downloadAll,
    retryFailed,
  } as const;
}

export type DownloadSignal = ReturnType<typeof downloadSignal>;
