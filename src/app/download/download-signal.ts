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
import { FileResponse, readFileExpiry, Slug } from '../api/api.models';
import { SecureApi } from '../api/secure-api';
import { StandardApi } from '../api/standard-api';
import { TransferApi } from '../api/transfer-api';
import { SecureSessionSignal, secureSessionSignal } from '../secure/secure-session-signal';
import { SecureFile } from '../secure/secure-types';
import { TransferExpirySignal } from '../transfer/transfer-expiry-signal';
import { appendTransferBatch, Transfer, transferProgress } from '../transfer/transfer-progress';
import {
  attachmentFilename,
  DownloadMode,
  DownloadProvider,
  downloadProviders,
} from './download-provider';

export type DownloadAction = DownloadMode | 'retry';

interface DownloadItem extends Omit<
  FileResponse,
  'expiresAt' | 'thumbnailUrl' | 'thumbnailLargeUrl'
> {
  readonly expiresAt: string | undefined;
  readonly hasPreview: boolean;
  readonly thumbnailSrc: Signal<string | null>;
  readonly thumbnailLargeSrc: string | null;
  readonly selected: boolean;
  readonly downloaded: boolean;
  readonly expired: boolean;

  /** Selected for download and waiting or running. */
  readonly queued: boolean;
  readonly downloading: boolean;
  readonly failed: boolean;
}

export interface DownloadSignal {
  readonly secure: boolean;
  readonly locked: Signal<boolean>;
  readonly unlocking: Signal<boolean>;
  readonly files: Signal<readonly DownloadItem[]>;
  readonly selectedCount: Signal<number>;
  readonly downloadedCount: Signal<number>;
  readonly failedCount: Signal<number>;
  readonly expiredCount: Signal<number>;
  readonly loading: Signal<boolean>;
  readonly queuing: Signal<boolean>;
  readonly activeAction: Signal<DownloadAction | null>;
  readonly canShare: Signal<boolean>;
  readonly canDownloadAll: Signal<boolean>;
  readonly confirmDownloadAll: Signal<boolean>;
  readonly canRetry: Signal<boolean>;
  readonly progress: Signal<number>;
  readonly error: Signal<string | null>;
  readonly folderError: Signal<string | null>;

  load(userSecret?: string): void;

  lock(): void;

  changeUuid(uuid: string): void;

  setSelected(file: DownloadItem, selected: boolean): void;

  download(file: DownloadItem): void;

  downloadAll(mode?: DownloadMode, selection?: 'remaining' | 'repeat'): void;

  retryFailed(): void;
}

interface DownloadState {
  readonly files: readonly DownloadItem[];
  readonly transfers: readonly Transfer<DownloadItem>[];
  readonly loading: boolean;
  readonly error: string | null;
}

/** Replace a single row without changing the snapshot used by the running batch. */
function updateRow(
  files: readonly DownloadItem[],
  slug: Slug,
  changes: Partial<
    Pick<DownloadItem, 'downloaded' | 'downloading' | 'failed' | 'queued' | 'selected'>
  >,
): readonly DownloadItem[] {

  const index = files.findIndex((file) => file.slug === slug);

  if (index < 0) {
    return files;
  }

  const updated = files.slice();

  updated[index] = { ...files[index], ...changes };

  if (changes.failed && index > 0) {
    updated.unshift(...updated.splice(index, 1));
  }

  return updated;
}

/** Create in a component injection context. Reset when the router reuses this page for a new link. */
export function downloadSignal(uuid: string): DownloadSignal {

  const api = inject(TransferApi);

  const secure = api instanceof SecureApi ? secureSessionSignal(api, () => uuid) : null;

  const locked = computed(() => secure?.locked() ?? false);

  const cancel = new Subject<void>();

  const providers = downloadProviders();

  const batchAction = signal<DownloadAction | null>(null);

  let retryMode: DownloadMode = 'async';

  const choosing = signal(false);

  const folderError = signal<string | null>(null);

  let nextSaveAt = 0;

  const destroyRef = inject(DestroyRef);

  // Batches and secure previews take turns. Each provider limits work within its batch.
  const queue = new Subject<Observable<unknown>>();

  queue.pipe(concatAll(), takeUntil(cancel), repeat(), takeUntilDestroyed(destroyRef)).subscribe();

  const state = signal<DownloadState>({
    files: [],
    transfers: [],
    loading: false,
    error: null,
  });

  const expiry = new TransferExpirySignal(
    () => uuid,
    (reason) =>
      reset(
        reason === 'expired'
          ? 'This transfer has expired.'
          : 'Could not verify access to this transfer. Try again.',
      ),
  );

  const transfers = computed(() => state().transfers);

  const listing = computed(() => {

    const rows = state().files;

    let expiredRows: DownloadItem[] | undefined;
    let selected = 0;
    let downloaded = 0;
    let failed = 0;
    let expired = 0;
    let queued = false;

    for (let index = 0; index < rows.length; index++) {
      const file = rows[index];

      queued ||= file.queued;

      if (expiry.isExpired(file.expiresAt)) {
        // Keep the original list when all files are available.
        expiredRows ??= [...rows];
        expiredRows[index] = { ...file, expired: true, selected: false };
        expired++;
      } else if (file.selected) {
        selected++;
        downloaded += Number(file.downloaded);
        failed += Number(file.failed);
      }
    }

    return { files: expiredRows ?? rows, selected, downloaded, failed, expired, queued };
  });

  const files = computed(() => listing().files);

  const queuing = computed(() => choosing() || listing().queued);

  const canDownloadAll = computed(() => !state().loading && !queuing() && listing().selected > 0);

  const confirmDownloadAll = computed(() => {

    const { selected, downloaded, failed } = listing();

    return selected > 0 && (downloaded === selected || failed === selected);
  });

  const canRetry = computed(() => canDownloadAll() && listing().failed > 0);

  function reset(message: string | null = null): void {

    expiry.reset();

    cancel.next();

    secure?.lock();

    providers.reset();

    retryMode = 'async';

    folderError.set(null);

    state.set({ files: [], transfers: [], loading: false, error: message });
  }

  destroyRef.onDestroy(() => {

    if (secure) {
      reset();

      return;
    }

    providers.reset();

    state.update((current) => ({
      ...current,
      files: current.files.map((file) => ({ ...file, queued: false, downloading: false })),
      transfers: [],
    }));
  });

  function secureEntry({ slug, size }: DownloadItem): SecureFile {

    return { slug, size };
  }

  function showPreview(
    thumbnail: WritableSignal<string | null>,
    image: Blob,
    expiresAt: string,
  ): void {

    const url = URL.createObjectURL(image);

    thumbnail.set(url);

    expiry
      .whenExpired(expiresAt)
      .pipe(
        takeUntil(cancel),
        takeUntilDestroyed(destroyRef),
        finalize(() => {

          thumbnail.set(null);

          URL.revokeObjectURL(url);
        }),
      )
      .subscribe();
  }

  function loadPreviews(
    session: SecureSessionSignal,
    rows: readonly (DownloadItem & { thumbnailSrc: WritableSignal<string | null> })[],
  ): void {

    let index = 0;

    // Give downloads priority after the active preview. Skip rows that expired while waiting.
    const nextPreview: Observable<Blob> = defer(() => {

      while (index < rows.length) {
        const row = rows[index++];

        const { expiresAt, thumbnailSrc } = row;

        if (!row.hasPreview || !expiresAt || !expiry.canDownload(expiresAt)) {
          continue;
        }

        return api.downloadThumbnail(uuid, row.slug).pipe(
          concatMap((bytes) => {

            if (!bytes || !expiry.canDownload(expiresAt)) {
              return EMPTY;
            }

            return session.decrypt({
              entry: secureEntry(row),
              preview: true,
              deadline: expiry.localDeadline(expiresAt),
              bytes,
            });
          }),
          filter(() => expiry.canDownload(expiresAt)),
          takeUntil(expiry.whenExpired(expiresAt)),
          tap((image) => showPreview(thumbnailSrc, image, expiresAt)),
          catchError(() => EMPTY),
          tap({ complete: () => queue.next(nextPreview) }),
        );
      }

      return EMPTY;
    });

    queue.next(nextPreview);
  }

  function thumbnail(path: string | null): string | null {

    return path && api instanceof StandardApi ? api.thumbnailUrl(path) : null;
  }

  function load(userSecret = ''): void {

    if (
      destroyRef.destroyed ||
      state().loading ||
      files().length > 0 ||
      (locked() && !userSecret)
    ) {
      return;
    }

    state.update((current) => ({ ...current, loading: true, error: null }));

    const list = defer(() => api.listFiles(uuid)).pipe(
      concatMap(({ files }) => (secure ? secure.decodeFiles(files) : of(files))),
    );

    const request =
      secure && locked() ? secure.unlock(userSecret).pipe(concatMap(() => list)) : list;

    request.pipe(takeUntil(cancel), takeUntilDestroyed(destroyRef)).subscribe({
      next: (files) => {

        const rows = files.map(({ thumbnailUrl, thumbnailLargeUrl, ...file }) => ({
          ...file,
          expiresAt: readFileExpiry(file.expiresAt),
          hasPreview: !!thumbnailUrl,
          thumbnailSrc: signal(thumbnail(thumbnailUrl)),
          thumbnailLargeSrc: thumbnail(thumbnailLargeUrl),
          selected: true,
          downloaded: false,
          expired: false,
          queued: false,
          downloading: false,
          failed: false,
        }));

        expiry.watchFiles(rows);

        state.update((current) => ({ ...current, files: rows, loading: false }));

        if (secure) {
          loadPreviews(secure, rows);
        }
      },
      error: () => {

        if (locked()) {
          reset(
            'Could not unlock these files. Check your transfer key and whether the link has expired.',
          );

          return;
        }

        // Retry a failed listing with the accepted key until the user relocks or access ends.
        state.update((current) => ({
          ...current,
          loading: false,
          error: 'Could not load the file list.',
        }));
      },
    });
  }

  function changeUuid(next: string): void {

    if (next === uuid || destroyRef.destroyed) {
      return;
    }

    reset();

    uuid = next;

    if (!secure) {
      load();
    }
  }

  if (!secure) {
    load();
  }

  function settleTransfer(
    transfer: Transfer<DownloadItem>,
    status: 'complete' | 'failed' | 'expired',
  ): void {

    transfer.status.set(status === 'expired' ? 'failed' : status);

    state.update((current) => ({
      ...current,
      files: updateRow(current.files, transfer.file.slug, {
        downloaded: status === 'complete',
        queued: false,
        downloading: false,
        failed: status === 'failed',
      }),
      transfers:
        status === 'expired'
          ? current.transfers.filter((item) => item !== transfer)
          : current.transfers,
    }));
  }

  function startDownloads(
    matches: (file: DownloadItem) => boolean,
    action: DownloadAction | null,
  ): void {

    if (destroyRef.destroyed || choosing()) {
      return;
    }

    const current = state();

    // Snapshot the visible order and mark the whole batch before a request can finish.
    const batch: Transfer<DownloadItem>[] = [];

    const files = current.files.map((file) => {

      if (!file.selected || file.queued || !matches(file) || !expiry.canDownload(file.expiresAt)) {
        return file;
      }

      batch.push(new Transfer(file));

      return { ...file, downloaded: false, queued: true, downloading: false, failed: false };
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
            transfers: appending ? appendTransferBatch(current.transfers, batch, matches) : batch,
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

    state.update((current) => ({
      ...current,
      files: updateRow(current.files, transfer.file.slug, { downloading: true }),
    }));

    let attempts = 0;

    return transfer
      .request((file) => {

        // The file can expire while queued or between download attempts.
        if (!expiry.canDownload(file.expiresAt)) {
          throw new Error('File expired.');
        }

        attempts++;

        return api.downloadFileEvents(uuid, file.slug);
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

    if (destroyRef.destroyed || queuing() || !expiry.canDownload(file.expiresAt)) {
      return;
    }

    state.update((current) => ({
      ...current,
      files: updateRow(current.files, file.slug, { selected }),
    }));
  }

  function download(file: DownloadItem): void {

    startDownloads((entry) => entry.slug === file.slug, null);
  }

  function downloadAll(
    mode: DownloadMode = 'async',
    selection: 'remaining' | 'repeat' = 'remaining',
  ): void {

    if (canDownloadAll()) {
      startDownloads((file) => !file.downloaded || selection === 'repeat', mode);
    }
  }

  function retryFailed(): void {

    if (canRetry()) {
      startDownloads((file) => file.failed, 'retry');
    }
  }

  return {
    secure: !!secure,
    locked,
    unlocking: computed(() => secure?.unlocking() ?? false),
    canShare: computed(() => files().length > listing().expired),
    canDownloadAll,
    confirmDownloadAll,
    canRetry,
    load,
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
    error: computed(() => state().error),
    folderError: folderError.asReadonly(),
    setSelected,
    download,
    downloadAll,
    retryFailed,
  };
}
