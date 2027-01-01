import { DestroyRef, inject, Signal, signal, WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  catchError,
  concatMap,
  EMPTY,
  filter,
  finalize,
  Observable,
  Subject,
  takeUntil,
  tap,
} from 'rxjs';
import { FileResponse, readFileExpiry } from '../api/api.models';
import { StandardApi } from '../api/standard-api';
import { TransferApi } from '../api/transfer-api';
import { SecureSessionSignal } from '../secure/secure-session-signal';
import { SecureFile } from '../secure/secure-types';
import { TransferExpirySignal } from '../transfer/transfer-expiry-signal';

export interface FileThumbnails {
  readonly thumbnailSrc: Signal<string | null>;
  readonly thumbnailLargeSrc: string | null;
}

export interface SecurePreview {
  readonly fileUuid: string;
  readonly entry: SecureFile;
  readonly expiresAt: string;
  readonly source: WritableSignal<string | null>;
  readonly removed: Subject<void>;
}

/** Build previews from a sender snapshot or a recipient listing, never from an original download. */
export function filePreviews(
  uuid: () => string,
  expiry: TransferExpirySignal,
  cancel: Observable<void>,
  queue: Subject<() => Observable<unknown>>,
  decrypt: SecureSessionSignal['decrypt'] | undefined,
) {

  const api = inject(TransferApi);

  const destroyRef = inject(DestroyRef);

  const previews = new Map<string, SecurePreview>();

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

  function loadPreviews(pending: readonly SecurePreview[]): void {

    let index = 0;

    // Give transfers priority after the active preview. Skip rows removed while waiting.
    const nextPreview = (): Observable<Blob> => {

      while (index < pending.length) {
        const preview = pending[index++];

        const { fileUuid, entry, expiresAt, removed } = preview;

        if (!decrypt || previews.get(fileUuid) !== preview || !expiry.canDownload(expiresAt)) {
          continue;
        }

        return api.downloadThumbnail(uuid(), fileUuid).pipe(
          concatMap((bytes) => {

            if (!bytes || !expiry.canDownload(expiresAt)) {
              return EMPTY;
            }

            return decrypt({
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
          takeUntil(cancel),
        );
      }

      return EMPTY;
    };

    queue.next(nextPreview);
  }

  function thumbnail(fileUuid: string, path: string | null, large = false): string | null {

    return path && api instanceof StandardApi ? api.thumbnailUrl(uuid(), fileUuid, large) : null;
  }

  function prepare(
    file: FileResponse,
    pending: SecurePreview[],
    encryptedName?: string,
  ): FileThumbnails & { expiresAt: string | undefined } {

    const expiresAt = readFileExpiry(file.expiresAt);

    const thumbnailSrc = signal(thumbnail(file.uuid, file.thumbnailUrl));

    if (decrypt && file.thumbnailUrl && expiresAt) {
      if (!encryptedName) {
        throw new Error('Missing encrypted filename.');
      }

      pending.push({
        fileUuid: file.uuid,
        entry: { encryptedName, size: file.size },
        expiresAt,
        source: thumbnailSrc,
        removed: new Subject<void>(),
      });
    }

    return {
      expiresAt,
      thumbnailSrc,
      thumbnailLargeSrc: thumbnail(file.uuid, file.thumbnailLargeUrl, true),
    };
  }

  function update(removed: Iterable<string>, pending: SecurePreview[] = []): void {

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

      loadPreviews(pending);
    }
  }

  return {
    prepare,
    update,
    has: (fileUuid: string) => previews.has(fileUuid),
    clear: () => previews.clear(),
  };
}
