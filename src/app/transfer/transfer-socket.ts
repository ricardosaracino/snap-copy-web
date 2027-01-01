import { isPlatformBrowser } from '@angular/common';
import { DOCUMENT, inject, PLATFORM_ID, Service } from '@angular/core';
import { Observable, shareReplay, switchMap, timeout } from 'rxjs';
import { webSocket, WebSocketSubject } from 'rxjs/webSocket';
import { injectApiBaseUrl } from '../api/api-base-url';
import { EventFrame, parseFrame } from './transfer-event-protocol';

function eventUrl(document: Document): string | undefined {

  const url = new URL(injectApiBaseUrl() + '/events', document.baseURI);

  if (url.protocol === 'https:') {
    url.protocol = 'wss:';
  } else if (
    url.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  ) {
    url.protocol = 'ws:';
  } else {
    return undefined;
  }

  return url.href;
}

/** Share one open WebSocket across all active subscriptions in this browser app. */
@Service()
export class TransferSocket {

  private readonly url = isPlatformBrowser(inject(PLATFORM_ID))
    ? eventUrl(inject(DOCUMENT))
    : undefined;

  private sequence = 0;

  // Only expose an open socket. A queued subscribe could outlive its ticket or its watcher.
  private readonly connection = new Observable<WebSocketSubject<EventFrame>>((observer) => {

    const socket = webSocket<EventFrame>({
      url: this.url!,
      deserializer: ({ data }) => parseFrame(data),
      openObserver: { next: () => observer.next(socket) },
    });

    // Even a clean server close requires a fresh ticket for each active scope.
    return socket.subscribe({
      error: (error: unknown) => observer.error(error),
      complete: () => observer.error(new Error('Event socket closed.')),
    });
  }).pipe(shareReplay({ bufferSize: 1, refCount: true }));

  get available(): boolean {

    return !!this.url && typeof WebSocket !== 'undefined';
  }

  frames(ticket: string, deadline: number): Observable<EventFrame> {

    const sub = String(++this.sequence);

    return this.connection.pipe(
      switchMap((socket) => {

        if (deadline <= Date.now()) {
          throw new Error('Event ticket expired.');
        }

        return socket.multiplex(
          () => ({ v: 1, type: 'subscribe', sub, ticket }),
          () => ({ v: 1, type: 'unsubscribe', sub }),
          (frame) => frame.sub === sub,
        );
      }),
      timeout({ first: Math.min(10_000, deadline - Date.now()) }),
    );
  }
}
