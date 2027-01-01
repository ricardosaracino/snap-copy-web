import { isPlatformBrowser } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, DOCUMENT, inject, PLATFORM_ID, Service } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  auditTime,
  connect,
  distinctUntilChanged,
  EMPTY,
  filter,
  finalize,
  fromEvent,
  map,
  merge,
  Observable,
  of,
  race,
  retry,
  shareReplay,
  startWith,
  switchMap,
  takeWhile,
  timeout,
  timer,
} from 'rxjs';
import { webSocket, WebSocketSubject } from 'rxjs/webSocket';
import { injectApiBaseUrl } from '../api/api-base-url';
import { EventScope, EventTicketApi, eventToken } from '../api/event-ticket-api';
import { receiveAccessEnded } from './receive-access';

export type TransferEvent =
  | { type: 'snapshot' | 'changed'; revision: number; epoch: string }
  | { type: 'ended' | 'reconnecting' | 'offline'; revision: number };

type Frame =
  | {
      v: 1;
      type:
        'subscribed' | 'receive.changed' | 'transfer.changed' | 'receipt.changed' | 'scope.ended';
      sub: string;
      epoch: string;
      rev: number;
    }
  | { v: 1; type: 'error'; sub: string; code: string };

const frameEncoder = new TextEncoder();

function parseFrame(data: unknown): Frame {

  if (typeof data !== 'string' || data.length > 4096 || frameEncoder.encode(data).length > 4096) {
    throw new Error('Invalid event frame.');
  }

  const frame: Partial<Frame> | null = JSON.parse(data);

  if (frame?.v !== 1 || typeof frame.sub !== 'string' || !frame.sub) {
    throw new Error('Invalid event subscription.');
  }

  const { type, sub } = frame;

  if (type === 'error' && typeof frame.code === 'string') {
    return { v: 1, type, sub, code: frame.code };
  }

  if (
    type === 'subscribed' ||
    type === 'receive.changed' ||
    type === 'transfer.changed' ||
    type === 'receipt.changed' ||
    type === 'scope.ended'
  ) {
    const { epoch, rev } = frame;

    if (
      typeof epoch === 'string' &&
      epoch &&
      typeof rev === 'number' &&
      Number.isSafeInteger(rev) &&
      rev >= 0
    ) {
      return { v: 1, type, sub, epoch, rev };
    }
  }

  throw new Error('Invalid event payload.');
}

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

function retryDeadline(error: HttpErrorResponse): number {

  const header = error.headers.get('Retry-After');

  if (!header) {
    return 0;
  }

  return /^\d+$/.test(header) ? Date.now() + Number(header) * 1000 : Date.parse(header);
}

function waitUntil(deadline: number): Observable<void> {

  const remaining = deadline - Date.now();

  if (!(remaining > 0)) {
    return of(undefined);
  }

  return timer(Math.min(remaining, 2_147_483_647)).pipe(switchMap(() => waitUntil(deadline)));
}

/** One socket per browser app. The receiver checks file availability over HTTP. */
@Service()
export class TransferEvents {

  private readonly tickets = inject(EventTicketApi);

  private readonly document = inject(DOCUMENT);

  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly url = this.browser ? eventUrl(this.document) : undefined;

  private readonly destroyRef = inject(DestroyRef);

  private readonly channels = new Map<string, Observable<TransferEvent>>();

  private sequence = 0;

  // Only expose an open socket. A queued subscribe could outlive its ticket or its watcher.
  private readonly connection = new Observable<WebSocketSubject<Frame>>((observer) => {

    const socket = webSocket<Frame>({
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

  refreshes(scope: EventScope) {

    return this.watch(scope).pipe(
      switchMap((event) =>
        event.type === 'offline' || event.type === 'reconnecting'
          ? timer(5_000, 15_000)
          : of(event),
      ),
    );
  }

  watch(scope: EventScope): Observable<TransferEvent> {

    if (!this.browser) {
      return EMPTY;
    }

    if (!this.url || typeof WebSocket === 'undefined') {
      return of({ type: 'offline', revision: 0 });
    }

    return new Observable<TransferEvent>((observer) => {

      const key = JSON.stringify([scope.kind, scope.id, scope.mode, eventToken(scope)]);

      let events = this.channels.get(key);

      if (!events) {
        events = this.channel(scope).pipe(
          finalize(() => this.channels.delete(key)),
          shareReplay({ bufferSize: 1, refCount: true }),
        );
        this.channels.set(key, events);
      }

      return events.subscribe(observer);
    }).pipe(
      // A new watcher still needs a snapshot when another watcher has already seen changes.
      map((event, index): TransferEvent =>
        index === 0 && event.type === 'changed' ? { ...event, type: 'snapshot' } : event,
      ),
      takeUntilDestroyed(this.destroyRef),
    );
  }

  private channel(scope: EventScope): Observable<TransferEvent> {

    return new Observable<TransferEvent>((observer) => {

      const visibility = fromEvent(this.document, 'visibilitychange');

      const resume = merge(visibility, fromEvent(window, 'online')).pipe(
        filter(() => !this.document.hidden),
      );

      const state = { revision: 0 };

      let retryAfter = 0;

      // Foreground and online events can interrupt backoff, but never Retry-After.
      const openChannel = () =>
        waitUntil(retryAfter).pipe(
          switchMap(() => this.tickets.issue(scope)),
          switchMap(({ ticket, deadline }) => this.listen(ticket, deadline, state)),
        );

      const retryDelay = (error: unknown, attempt: number) => {

        if (receiveAccessEnded(error)) {
          observer.next({ type: 'ended', revision: state.revision });

          return EMPTY;
        }

        if (error instanceof HttpErrorResponse) {
          retryAfter = retryDeadline(error);
        }

        if (attempt > 5) {
          observer.next({ type: 'offline', revision: state.revision });

          return resume;
        }

        observer.next({ type: 'reconnecting', revision: state.revision });

        return race(resume, timer(1000 * 2 ** (attempt - 1) + Math.random() * 250));
      };

      return visibility
        .pipe(
          startWith(null),
          map(() => this.document.hidden),
          distinctUntilChanged(),
          switchMap((hidden) => (hidden ? EMPTY : openChannel())),
          retry({ resetOnSuccess: true, delay: retryDelay }),
        )
        .subscribe(observer);
    }).pipe(takeWhile((event) => event.type !== 'ended', true));
  }

  private frames(ticket: string, deadline: number): Observable<Frame> {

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

  private listen(
    ticket: string,
    deadline: number,
    state: { revision: number },
  ): Observable<TransferEvent> {

    let epoch: string | undefined;

    return this.frames(ticket, deadline).pipe(
      map((frame): TransferEvent | null => {

        if (frame.type === 'error') {
          if (frame.code === 'DENIED') {
            return { type: 'ended', revision: state.revision };
          }

          throw new Error('Event subscription failed.');
        }

        const { type, rev } = frame;

        if (type === 'subscribed' && !epoch) {
          epoch = frame.epoch;
          state.revision = rev;

          return { type: 'snapshot', revision: rev, epoch };
        }

        if (epoch !== frame.epoch) {
          throw new Error('Event epoch changed.');
        }

        if (type === 'scope.ended') {
          return { type: 'ended', revision: rev };
        }

        if (type.endsWith('.changed') && rev > state.revision) {
          state.revision = rev;

          return { type: 'changed', revision: rev, epoch };
        }

        return null;
      }),
      filter((event) => event !== null),
      // Batch only changes. Snapshots and terminal events must reach watchers immediately.
      connect((events) =>
        merge(
          events.pipe(filter((event) => event.type !== 'changed')),
          events.pipe(
            filter((event) => event.type === 'changed'),
            auditTime(200),
          ),
        ),
      ),
    );
  }
}
