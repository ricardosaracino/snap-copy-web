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

export function transferDeadline(headers: HttpHeaders, fallback?: string): number {

  return Date.parse(headers.get(TRANSFER_HEADER) ?? fallback ?? '');
}

@Service()
export class TransferUpdates {

  readonly responses = new Subject<{ url: string; deadline: number; time: number }>();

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

      const deadline = transferDeadline(event.headers, fallback);

      const time = serverTime(event.headers);

      if (deadline > time) {
        received = true;
        updates.responses.next({ url, deadline, time });
      }
    }),
  );
};
