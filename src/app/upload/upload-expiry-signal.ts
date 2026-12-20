import { computed, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  catchError,
  concatMap,
  defer,
  EMPTY,
  finalize,
  map,
  Observable,
  of,
  retry,
  Subject,
  takeUntil,
  timeout,
} from 'rxjs';
import { TransferApi } from '../api/transfer-api';
import { TransferExpirySignal } from '../transfer/transfer-expiry-signal';
import type { UploadSuccess } from './upload-signal';

export function uploadExpirySignal(
  api: TransferApi,
  currentUuid: () => string,
  results: () => readonly UploadSuccess[],
  cancel: Observable<void>,
  end: (reason: 'expired' | 'unverified') => void,
) {

  const checkingExpiries = signal(false);

  const expiry = new TransferExpirySignal(currentUuid, end);

  const refresh = new Subject<void>();

  let known = new WeakMap<UploadSuccess, string | undefined>();

  let refreshNeeded = false;

  const expiries = toSignal(
    refresh.pipe(
      concatMap(() => {

        if (!refreshNeeded) {
          return EMPTY;
        }

        refreshNeeded = false;

        checkingExpiries.set(true);

        // Match each expiry to the exact result that requested it, even after replacement.
        const requested = results();

        return defer(() => api.listFiles(currentUuid())).pipe(
          timeout(10_000),
          retry(1),
          catchError(() => of(null)),
          map((listing) => {

            const byToken = new Map(
              listing?.files.map((file) => [file.encFilename, file.expiresAt]),
            );

            const times = new WeakMap<UploadSuccess, string | undefined>();

            const unverified = new WeakSet<UploadSuccess>();

            for (const result of requested) {
              // A failed request tells us nothing about a newly uploaded file's deadline.
              if (!listing && !known.has(result)) {
                unverified.add(result);

                continue;
              }

              const previous = known.get(result);

              // Preserve confirmed deadlines on network errors and past times for expired rows.
              const fallback = !listing || expiry.isExpired(previous) ? previous : undefined;

              times.set(result, byToken.get(result.encFilename) ?? fallback);
            }

            known = times;

            expiry.watchFiles(requested.map((result) => times.get(result)));

            return { times, unverified };
          }),
          takeUntil(cancel),
          finalize(() => checkingExpiries.set(false)),
        );
      }),
    ),
  );

  return {
    reset: () => {

      expiry.reset();

      refreshNeeded = false;

      known = new WeakMap();
    },
    completedFiles: computed(() => {

      const times = expiries()?.times;

      const completed = new Map<File, string | undefined>();

      for (const result of results()) {
        completed.set(result.file, times?.get(result));
      }

      return completed;
    }),
    expiredFiles: computed(() => {

      const times = expiries()?.times;

      return new Set(
        results()
          .filter((result) => times?.has(result) && expiry.isExpired(times.get(result)))
          .map((result) => result.file),
      );
    }),
    unverifiedFiles: computed(() => {

      const unverified = expiries()?.unverified;

      return new Set(
        results()
          .filter((result) => unverified?.has(result))
          .map(({ file }) => file),
      );
    }),
    checkingExpiries: checkingExpiries.asReadonly(),
    refreshExpiries: () => {

      // Combine uploads that finished during the previous listing into one follow-up.
      if (refreshNeeded) {
        return;
      }

      refreshNeeded = true;

      refresh.next();
    },
  };
}
