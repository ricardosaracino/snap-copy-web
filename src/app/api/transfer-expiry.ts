import { HttpEventType, HttpHeaders, HttpInterceptorFn } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { filter, Subject, tap } from 'rxjs';

const TRANSFER_HEADER = 'Transfer-Expires-At';

export function serverTime(headers: HttpHeaders): number {

  const date = Date.parse(headers.get('Date') ?? '');

  const now = Date.now();

  // HTTP dates have one-second resolution. Keep local precision when the clocks agree.
  return Number.isFinite(date) && Math.abs(date - now) >= 1000 ? date : now;
}

export interface TransferWindow {
  readonly deadline: number;
  readonly time: number;
}

/** Only transfer creation can supply a deadline when the response header is absent. */
export function activeTransferWindow(
  headers: HttpHeaders,
  fallback?: string,
): TransferWindow | undefined {

  const expiresAt = headers.get(TRANSFER_HEADER) ?? fallback;

  if (!expiresAt) {
    return;
  }

  const deadline = Date.parse(expiresAt);

  const time = serverTime(headers);

  return deadline > time ? { deadline, time } : undefined;
}

@Service()
export class TransferUpdates {

  readonly responses = new Subject<TransferWindow & { url: string }>();

  forTransfer(baseUrl: string, uuid: () => string) {

    const base = baseUrl + '/';

    return this.responses.pipe(
      filter(({ url }) => {

        if (!url.startsWith(base)) {
          return false;
        }

        const [route, id] = url.slice(base.length).split('/');

        return (
          id === encodeURIComponent(uuid()) &&
          ['transfer', 'upload', 'download', 'manifest', 'thumbnail'].includes(route)
        );
      }),
    );
  }
}

// Reads can stream for a long time. Only accept a write's deadline on its final success.
export const transferExpiryInterceptor: HttpInterceptorFn = (request, next) => {

  if (request.method === 'HEAD') {
    return next(request);
  }

  const updates = inject(TransferUpdates);

  const streaming = request.method === 'GET' && request.responseType === 'blob';

  let received = false;

  return next(request).pipe(
    tap((event) => {

      if (
        received ||
        (event.type !== HttpEventType.Response &&
          !(streaming && event.type === HttpEventType.ResponseHeader)) ||
        !event.ok
      ) {
        return;
      }

      const { url } = request;

      let fallback: string | undefined;

      if (
        request.method === 'PUT' &&
        url.includes('/transfer/') &&
        event.type === HttpEventType.Response
      ) {
        fallback = (event.body as { expiresAt?: string } | null)?.expiresAt;
      }

      const active = activeTransferWindow(event.headers, fallback);

      if (active) {
        received = true;
        updates.responses.next({ url, ...active });
      }
    }),
  );
};
