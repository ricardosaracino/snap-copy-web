import { auditTime, connect, filter, map, merge, Observable } from 'rxjs';
import type { EventScope } from '../api/event-ticket-api';

export type TransferEvent =
  | { type: 'snapshot' | 'changed'; revision: number; epoch: string }
  | { type: 'ended' | 'reconnecting' | 'offline'; revision: number };

export type EventFrame =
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

export function parseFrame(data: unknown): EventFrame {

  if (typeof data !== 'string' || data.length > 4096 || frameEncoder.encode(data).length > 4096) {
    throw new Error('Invalid event frame.');
  }

  const frame: Partial<EventFrame> | null = JSON.parse(data);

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

/** A fresh subscription can start at a lower revision, even within the same scope. */
export function subscriptionEvents(
  frames: Observable<EventFrame>,
  kind: EventScope['kind'],
  state: { revision: number },
): Observable<TransferEvent> {

  const changeType = `${kind}.changed`;

  let epoch: string | undefined;

  return frames.pipe(
    map((frame): TransferEvent | null => {

      if (frame.type === 'error') {
        // Only a fresh HTTP authorization check can distinguish a stale ticket from lost access.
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
        return rev < state.revision ? null : { type: 'ended', revision: rev };
      }

      if (type === changeType && rev > state.revision) {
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
