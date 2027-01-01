import { isPlatformBrowser } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, DOCUMENT, inject, PLATFORM_ID, Service } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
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
  skip,
  startWith,
  switchMap,
  takeWhile,
  timer,
} from 'rxjs';
import { EventScope, EventTicketApi, eventToken } from '../api/event-ticket-api';
import { receiveAccessEnded } from './receive-access';
import { subscriptionEvents, TransferEvent } from './transfer-event-protocol';
import { TransferSocket } from './transfer-socket';

export function isDisconnected(event: TransferEvent): boolean {

  return event.type === 'offline' || event.type === 'reconnecting';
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

/** Share tickets and reconnect state only between watchers with the same grant. */
@Service()
export class TransferEvents {

  private readonly tickets = inject(EventTicketApi);

  private readonly document = inject(DOCUMENT);

  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly socket = inject(TransferSocket);

  private readonly visible = this.browser
    ? fromEvent(this.document, 'visibilitychange').pipe(
        startWith(null),
        map(() => !this.document.hidden),
        distinctUntilChanged(),
        shareReplay({ bufferSize: 1, refCount: true }),
      )
    : EMPTY;

  private readonly destroyRef = inject(DestroyRef);

  private readonly channels = new Map<string, Observable<TransferEvent>>();

  pollWhileVisible(kind: EventScope['kind']): Observable<void> {

    return this.visible.pipe(
      switchMap((visible) => (visible ? timer(5_000, kind === 'receive' ? 5_000 : 15_000) : EMPTY)),
      map(() => undefined),
      takeUntilDestroyed(this.destroyRef),
    );
  }

  refreshes(scope: EventScope): Observable<void> {

    return this.watch(scope).pipe(
      // A retry is still part of the same outage. Keep the original polling schedule.
      distinctUntilChanged(
        (previous, current) => isDisconnected(previous) && isDisconnected(current),
      ),
      switchMap((event) =>
        isDisconnected(event) ? this.pollWhileVisible(scope.kind) : of(undefined),
      ),
    );
  }

  watch(scope: EventScope): Observable<TransferEvent> {

    if (!this.browser) {
      return EMPTY;
    }

    if (!this.socket.available) {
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

      const resume = merge(this.visible.pipe(skip(1)), fromEvent(window, 'online')).pipe(
        filter(() => !this.document.hidden),
      );

      const state = { revision: 0 };

      let retryAfter = 0;

      // Foreground and online events can interrupt backoff, but never Retry-After.
      const openChannel = () =>
        waitUntil(retryAfter).pipe(
          switchMap(() => this.tickets.issue(scope)),
          switchMap(({ ticket, deadline }) =>
            subscriptionEvents(this.socket.frames(ticket, deadline), scope.kind, state),
          ),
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

      return this.visible
        .pipe(
          switchMap((visible) => (visible ? openChannel() : EMPTY)),
          retry({ resetOnSuccess: true, delay: retryDelay }),
        )
        .subscribe(observer);
    }).pipe(takeWhile((event) => event.type !== 'ended', true));
  }
}
