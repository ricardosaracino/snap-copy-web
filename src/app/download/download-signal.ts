import { computed, DestroyRef, inject, Signal, signal, WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  catchError,
  concatMap,
  defer,
  EMPTY,
  filter,
  finalize,
  from,
  mergeMap,
  Observable,
  of,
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
import { browserDownload } from './browser-download';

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
  readonly canDownloadAll: Signal<boolean>;
  readonly confirmDownloadAll: Signal<boolean>;
  readonly canRetry: Signal<boolean>;
  readonly progress: Signal<number>;
  readonly error: Signal<string | null>;

  load(userSecret?: string): void;

  lock(): void;

  changeUuid(uuid: string): void;

  setSelected(file: DownloadItem, selected: boolean): void;

  download(file: DownloadItem): void;

  downloadAll(mode?: 'remaining' | 'repeat'): void;

  retryFailed(): void;
}

interface DownloadState {
  readonly files: readonly DownloadItem[];
  readonly transfers: readonly Transfer<DownloadItem>[];
  readonly loading: boolean;
  readonly error: string | null;
}

/** Create in a component injection context. Reset when the router reuses this page for a new link. */
export function downloadSignal(uuid: string): DownloadSignal {

  const api = inject(TransferApi);

  const secure = api instanceof SecureApi ? secureSessionSignal(api, () => uuid) : null;

  const locked = computed(() => secure?.locked() ?? false);

  const cancel = new Subject<void>();

  const browser = browserDownload();

  const destroyRef = inject(DestroyRef);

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

  const queuing = computed(() => listing().queued);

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

    browser.releaseUrls();

    state.set({ files: [], transfers: [], loading: false, error: message });
  }

  destroyRef.onDestroy(() => {

    if (secure) {
      reset();

      return;
    }

    browser.releaseUrls();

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

    // Hold the row's signal so reordering or selecting rows cannot redirect a preview.
    from(rows)
      .pipe(
        filter((row) => row.hasPreview),
        mergeMap(
          (row) =>
            defer(() => {

              const { expiresAt, thumbnailSrc } = row;

              if (!expiresAt || !expiry.canDownload(expiresAt)) {
                return EMPTY;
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
              );
            }).pipe(catchError(() => EMPTY)),
          2,
        ),
        takeUntil(cancel),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe();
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

    const { slug } = transfer.file;

    const failed = status === 'failed';

    state.update((current) => {

      const files = [...current.files];

      const index = files.findIndex((file) => file.slug === slug);

      files[index] = {
        ...files[index],
        downloaded: status === 'complete',
        queued: false,
        downloading: false,
        failed,
      };

      if (failed && index > 0) {
        files.unshift(...files.splice(index, 1));
      }

      const transfers =
        status === 'expired'
          ? current.transfers.filter((item) => item !== transfer)
          : current.transfers;

      return { ...current, files, transfers };
    });
  }

  function startDownloads(matches: (file: DownloadItem) => boolean): void {

    if (destroyRef.destroyed) {
      return;
    }

    const current = state();

    // Snapshot the visible order and mark the whole batch before a request can finish.
    const batch: Transfer<DownloadItem>[] = [];

    const accepted = new Set<Slug>();

    const files = current.files.map((file) => {

      if (!file.selected || file.queued || !matches(file) || !expiry.canDownload(file.expiresAt)) {
        return file;
      }

      batch.push(new Transfer(file));

      accepted.add(file.slug);

      return { ...file, downloaded: false, queued: true, downloading: false, failed: false };
    });

    if (!batch.length) {
      return;
    }

    state.set({
      ...current,
      files,
      transfers: appendTransferBatch(current.transfers, batch, (file) => accepted.has(file.slug)),
    });

    from(batch)
      .pipe(
        concatMap((transfer, index) => {

          if (!expiry.canDownload(transfer.file.expiresAt)) {
            settleTransfer(transfer, 'expired');

            return EMPTY;
          }

          return index === 0
            ? downloadFile(transfer)
            : timer(250).pipe(concatMap(() => downloadFile(transfer)));
        }),
        takeUntil(cancel),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe();
  }

  function downloadFile(transfer: Transfer<DownloadItem>): Observable<Blob> {

    state.update((current) => ({
      ...current,
      files: current.files.map((file) =>
        file.slug === transfer.file.slug ? { ...file, downloading: true } : file,
      ),
    }));

    return transfer
      .request((file) => {

        // The file can expire while queued or between download attempts.
        if (!expiry.canDownload(file.expiresAt)) {
          throw new Error('File expired.');
        }

        return api.downloadFileEvents(uuid, file.slug);
      })
      .pipe(
        concatMap(({ body, headers }) => {

          if (!body) {
            throw new Error('The download response has no body.');
          }

          const file = transfer.file;

          // The encrypted attachment name must never replace the decrypted display name.
          const disposition = secure ? null : headers.get('Content-Disposition');

          const bytes = secure
            ? secure.decrypt({ entry: secureEntry(file), preview: false, bytes: body })
            : of(body);

          return bytes.pipe(tap((blob) => browser.save(blob, file.filename, disposition)));
        }),
        tap(() => {

          settleTransfer(transfer, 'complete');
        }),
        retry(1),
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
      files: current.files.map((entry) =>
        entry.slug === file.slug ? { ...entry, selected } : entry,
      ),
    }));
  }

  function download(file: DownloadItem): void {

    startDownloads((entry) => entry.slug === file.slug);
  }

  function downloadAll(mode: 'remaining' | 'repeat' = 'remaining'): void {

    if (canDownloadAll()) {
      startDownloads((file) => !file.downloaded || mode === 'repeat');
    }
  }

  function retryFailed(): void {

    if (canRetry()) {
      startDownloads((file) => file.failed);
    }
  }

  return {
    secure: !!secure,
    locked,
    unlocking: computed(() => secure?.unlocking() ?? false),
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
    progress: transferProgress(transfers),
    error: computed(() => state().error),
    setSelected,
    download,
    downloadAll,
    retryFailed,
  };
}
