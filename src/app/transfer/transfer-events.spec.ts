import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../api/api-base-url';
import { EventScope } from '../api/event-ticket-api';
import { TransferEvent } from './transfer-event-protocol';
import { TransferEvents } from './transfer-events';

class TestSocket {
  static readonly OPEN = 1;
  static readonly instances: TestSocket[] = [];
  readyState = 0;
  readonly sent: { type: string; sub: string; ticket?: string }[] = [];
  onopen?: (event: Event) => void;
  onclose?: (event: CloseEvent) => void;
  onmessage?: (event: { data: unknown }) => void;

  constructor(readonly url: string) {
    TestSocket.instances.push(this);
  }

  open() {
    this.readyState = TestSocket.OPEN;
    this.onopen?.(new Event('open'));
  }

  send(message: string) {
    this.sent.push(JSON.parse(message));
  }

  receive(type: string, rev: number, sub = this.sent[0].sub, epoch = 'epoch') {
    this.onmessage?.({ data: JSON.stringify({ v: 1, type, sub, epoch, rev }) });
  }

  close() {
    this.disconnect(true);
  }

  disconnect(wasClean: boolean) {
    if (this.readyState === 3) {
      return;
    }
    this.readyState = 3;
    this.onclose?.(new CloseEvent('close', { wasClean }));
  }
}

describe('TransferEvents', () => {
  const scope: EventScope = {
    kind: 'receive',
    id: '00000000-0000-4000-8000-000000000001',
    writeToken: 'a'.repeat(43),
    mode: 'secure',
  };
  const otherScope: EventScope = {
    ...scope,
    id: '00000000-0000-4000-8000-000000000002',
    writeToken: 'b'.repeat(43),
  };
  const base = 'https://api.example.test/custom';
  const url = base + '/event-tickets';
  const ticket = 't'.repeat(43);
  const received: TransferEvent[] = [];
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', TestSocket);
    received.length = 0;
    TestSocket.instances.length = 0;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: base + '/' },
      ],
    });
  });

  afterEach(() => {
    try {
      http.verify();
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  function watch(transfer = scope) {
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(TransferEvents).watch(transfer).subscribe(event => received.push(event));
  }

  function issue(value = ticket, ttl = 30000) {
    const request = http.expectOne({ method: 'POST', url });
    request.flush({ ticket: value, expiresAt: new Date(Date.now() + ttl).toISOString() });
    return request.request;
  }

  it('never requests tickets or creates a socket during prerender', () => {
    TestBed.overrideProvider(PLATFORM_ID, { useValue: 'server' });
    expect(watch().closed).toBe(true);
    expect(TestSocket.instances).toHaveLength(0);
    expect(received).toEqual([]);
  });

  it('keeps cleartext connections local', () => {
    TestBed.overrideProvider(API_BASE_URL, { useValue: 'http://example.test/files' });
    watch();
    expect(received).toEqual([{ type: 'offline', revision: 0 }]);
    expect(TestSocket.instances).toHaveLength(0);
  });

  it('shares one subscription for duplicate grants and one socket across distinct scopes', () => {
    const first = watch();
    const second = watch({ ...scope });
    const request = issue();
    expect(request.body).toEqual({ kind: 'receive', id: scope.id, mode: 'secure' });
    expect(request.headers.get('Authorization')).toBe('Bearer ' + scope.writeToken);
    const other = watch(otherScope);
    issue('s'.repeat(43));
    expect(TestSocket.instances).toHaveLength(1);
    const [socket] = TestSocket.instances;
    expect(socket.url).toBe('wss://api.example.test/custom/events');
    expect(socket.sent).toHaveLength(0);
    socket.open();
    const [firstSub, otherSub] = socket.sent;
    expect(firstSub).toEqual({ v: 1, type: 'subscribe', sub: firstSub.sub, ticket });
    expect(otherSub.sub).not.toBe(firstSub.sub);
    expect(otherSub.ticket).toBe('s'.repeat(43));
    expect(received).toEqual([]);
    socket.receive('subscribed', 7);
    expect(received).toEqual(Array(2).fill({ type: 'snapshot', revision: 7, epoch: 'epoch' }));
    first.unsubscribe();
    expect(socket.sent).toHaveLength(2);
    second.unsubscribe();
    expect(socket.sent[2]).toEqual({ v: 1, type: 'unsubscribe', sub: firstSub.sub });
    expect(socket.readyState).toBe(TestSocket.OPEN);
    other.unsubscribe();
    expect(socket.readyState).toBe(3);
  });

  it('keeps listing and receipt events isolated on the same transfer', () => {
    const { id, mode } = scope;
    watch({ kind: 'transfer', id, mode });
    expect(issue().headers.has('Authorization')).toBe(false);
    const receiptToken = 'b'.repeat(43);
    watch({ kind: 'receipt', id, mode, receiptToken });
    expect(issue('r'.repeat(43)).headers.get('Authorization')).toBe('Bearer ' + receiptToken);
    const [socket] = TestSocket.instances;
    socket.open();
    const [listing, receipt] = socket.sent;
    socket.receive('subscribed', 0, listing.sub);
    socket.receive('subscribed', 0, receipt.sub);
    socket.receive('receipt.changed', 20, listing.sub);
    socket.receive('transfer.changed', 20, receipt.sub);
    socket.receive('transfer.changed', 1, listing.sub);
    socket.receive('receipt.changed', 2, receipt.sub);
    vi.advanceTimersByTime(200);
    expect(received.slice(2)).toEqual([
      { type: 'changed', revision: 1, epoch: 'epoch' },
      { type: 'changed', revision: 2, epoch: 'epoch' },
    ]);
  });

  it('coalesces duplicate and out-of-order changes and stops on scope expiry', () => {
    const subscription = watch();
    issue();
    const [socket] = TestSocket.instances;
    socket.open();
    socket.receive('subscribed', 7);
    for (const rev of [6, 7, 8, 8, 10, 9]) {
      socket.receive('receive.changed', rev);
    }
    vi.advanceTimersByTime(200);
    expect(received).toEqual([
      { type: 'snapshot', revision: 7, epoch: 'epoch' },
      { type: 'changed', revision: 10, epoch: 'epoch' },
    ]);
    const duplicate = watch({ ...scope });
    expect(received.at(-1)).toEqual({ type: 'snapshot', revision: 10, epoch: 'epoch' });
    duplicate.unsubscribe();
    socket.receive('receive.changed', 11);
    socket.receive('scope.ended', 12);
    vi.advanceTimersByTime(60000);
    expect(received.at(-1)).toEqual({ type: 'ended', revision: 12 });
    expect(subscription.closed).toBe(true);
    expect(socket.readyState).toBe(3);
  });

  it.each([true, false])(
    'renews only active subscriptions after a shared socket closes (wasClean = %s)',
    (wasClean) => {
      watch();
      issue();
      const other = watch(otherScope);
      issue('s'.repeat(43));
      const [old] = TestSocket.instances;
      old.open();
      old.receive('subscribed', 1);
      old.receive('subscribed', 2, old.sent[1].sub);
      old.receive('receive.changed', 3);
      old.disconnect(wasClean);
      expect(received.slice(2)).toEqual(
        expect.arrayContaining([
          { type: 'reconnecting', revision: 3 },
          { type: 'reconnecting', revision: 2 },
        ]),
      );
      other.unsubscribe();
      vi.advanceTimersByTime(1500);
      expect(issue('n'.repeat(43)).body.id).toBe(scope.id);
      const current = TestSocket.instances[1];
      current.open();
      expect(current.sent.map(message => message.ticket)).toEqual(['n'.repeat(43)]);
      current.receive('subscribed', 4);
      expect(received).toHaveLength(5);
      expect(received.at(-1)).toEqual({ type: 'snapshot', revision: 4, epoch: 'epoch' });
    },
  );

  it('drops a cancelled subscription while the shared socket is still opening', () => {
    const cancelled = watch();
    issue();
    watch(otherScope);
    issue('s'.repeat(43));
    cancelled.unsubscribe();
    const [socket] = TestSocket.instances;
    socket.open();
    expect(socket.sent.map(message => message.ticket)).toEqual(['s'.repeat(43)]);
    socket.receive('subscribed', 1);
    vi.advanceTimersByTime(60000);
    expect(received).toEqual([{ type: 'snapshot', revision: 1, epoch: 'epoch' }]);
  });

  it('checks ticket deadlines on open even when the timeout has not run yet', () => {
    const expired = watch();
    issue(ticket, 1000);
    watch(otherScope);
    issue('s'.repeat(43));
    vi.setSystemTime(Date.now() + 1500);
    const [socket] = TestSocket.instances;
    socket.open();
    expect(socket.sent.map(message => message.ticket)).toEqual(['s'.repeat(43)]);
    expect(received).toEqual([{ type: 'reconnecting', revision: 0 }]);
    expired.unsubscribe();
    socket.receive('subscribed', 1);
    expect(received.at(-1)?.type).toBe('snapshot');
  });

  it('renews only the affected scope when its epoch changes', () => {
    watch({ ...scope, mode: 'standard' });
    issue();
    const [socket] = TestSocket.instances;
    socket.open();
    socket.receive('subscribed', 7);
    watch(otherScope);
    issue('s'.repeat(43));
    const [firstSub, otherSub] = socket.sent;
    socket.receive('subscribed', 1, otherSub.sub);
    socket.receive('receive.changed', 8, firstSub.sub, 'new');
    expect(socket.sent[2]).toEqual({ v: 1, type: 'unsubscribe', sub: firstSub.sub });
    socket.receive('receive.changed', 2, otherSub.sub);
    vi.advanceTimersByTime(1500);
    expect(issue('n'.repeat(43)).body.mode).toBe('standard');
    expect(TestSocket.instances).toHaveLength(1);
    const renewed = socket.sent[3];
    expect(renewed.sub).not.toBe(firstSub.sub);
    expect(renewed.ticket).toBe('n'.repeat(43));
    socket.receive('scope.ended', 9, firstSub.sub);
    socket.receive('subscribed', 0, renewed.sub, 'new');
    expect(received.slice(2)).toEqual([
      { type: 'reconnecting', revision: 7 },
      { type: 'changed', revision: 2, epoch: 'epoch' },
      { type: 'snapshot', revision: 0, epoch: 'new' },
    ]);
  });

  it('cancels pending tickets and ignores old socket messages when modes change', () => {
    const initial = watch();
    const request = http.expectOne(url);
    initial.unsubscribe();
    expect(request.cancelled).toBe(true);
    const second = watch();
    issue();
    const [old] = TestSocket.instances;
    old.open();
    second.unsubscribe();
    watch({ ...scope, mode: 'standard' });
    expect(issue().body.mode).toBe('standard');
    const current = TestSocket.instances[1];
    current.open();
    old.receive('subscribed', 1, current.sent[0].sub);
    current.receive('subscribed', 2);
    expect(received).toEqual([{ type: 'snapshot', revision: 2, epoch: 'epoch' }]);
  });

  it('resubscribes with a fresh ticket once on foreground and requires a snapshot', () => {
    watch();
    issue();
    const [old] = TestSocket.instances;
    old.open();
    old.receive('subscribed', 7);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(old.readyState).toBe(3);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    issue('n'.repeat(43));
    const socket = TestSocket.instances[1];
    socket.open();
    expect(socket.sent[0].ticket).toBe('n'.repeat(43));
    socket.receive('subscribed', 1, socket.sent[0].sub, 'next');
    expect(received.at(-1)).toEqual({ type: 'snapshot', revision: 1, epoch: 'next' });
  });

  it('stops retrying blocked upgrades and resumes once on network recovery', () => {
    watch();
    for (let attempt = 0; attempt < 6; attempt++) {
      issue();
      TestSocket.instances[attempt].disconnect(false);
      vi.advanceTimersByTime(20000);
    }
    expect(received.map(event => event.type)).toEqual([
      'reconnecting', 'reconnecting', 'reconnecting', 'reconnecting', 'reconnecting', 'offline',
    ]);
    vi.advanceTimersByTime(60000);
    http.expectNone(url);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    http.expectNone(url);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    issue();
    TestSocket.instances[6].disconnect(false);
    expect(received.at(-1)?.type).toBe('offline');
    vi.advanceTimersByTime(60000);
    http.expectNone(url);
    window.dispatchEvent(new Event('online'));
    issue();
    const current = TestSocket.instances[7];
    current.open();
    current.receive('subscribed', 8);
    expect(received.at(-1)?.type).toBe('snapshot');
    current.disconnect(false);
    expect(received.at(-1)?.type).toBe('reconnecting');
  });

  it('keeps a single polling schedule through retries and stops it on resubscription', () => {
    http = TestBed.inject(HttpTestingController);
    const refresh = vi.fn();
    const { id, mode } = scope;
    const changes = TestBed.inject(TransferEvents)
      .refreshes({ kind: 'transfer', id, mode })
      .subscribe(refresh);
    issue();
    TestSocket.instances[0].disconnect(false);
    vi.advanceTimersByTime(1500);
    issue();
    TestSocket.instances[1].disconnect(false);
    vi.advanceTimersByTime(3499);
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    issue();
    const socket = TestSocket.instances[2];
    socket.open();
    socket.receive('subscribed', 1);
    vi.advanceTimersByTime(30000);
    expect(refresh).toHaveBeenCalledTimes(2);
    socket.receive('scope.ended', 2);
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(changes.closed).toBe(true);
  });

  it('pauses fallback polling in hidden tabs and cancels it with the last watcher', () => {
    http = TestBed.inject(HttpTestingController);
    vi.stubGlobal('WebSocket', undefined);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const refresh = vi.fn();
    const changes = TestBed.inject(TransferEvents)
      .refreshes({ kind: 'receipt', id: scope.id, mode: 'standard', receiptToken: 'r'.repeat(43) })
      .subscribe(refresh);
    vi.advanceTimersByTime(30000);
    expect(refresh).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(19999);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(2);
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(30000);
    expect(refresh).toHaveBeenCalledTimes(2);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(5000);
    expect(refresh).toHaveBeenCalledTimes(3);
    changes.unsubscribe();
    vi.advanceTimersByTime(30000);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('discards expired tickets, observes Retry-After and stops on permission loss', () => {
    const subscription = watch();
    issue(ticket, -1);
    vi.advanceTimersByTime(1500);
    expect(TestSocket.instances).toHaveLength(0);
    http.expectOne(url).flush(null, {
      status: 429, statusText: 'Slow down', headers: { 'Retry-After': '10' },
    });
    window.dispatchEvent(new Event('online'));
    vi.advanceTimersByTime(9999);
    http.expectNone(url);
    vi.advanceTimersByTime(1);
    http.expectOne(url).flush(null, { status: 403, statusText: 'Forbidden' });
    vi.advanceTimersByTime(60000);
    expect(received.at(-1)?.type).toBe('ended');
    expect(subscription.closed).toBe(true);
  });

  it('ignores a stale end but accepts an end at the current revision', () => {
    const subscription = watch();
    issue();
    const [socket] = TestSocket.instances;
    socket.open();
    socket.receive('subscribed', 4);
    socket.receive('scope.ended', 3);
    expect(subscription.closed).toBe(false);
    socket.receive('scope.ended', 4);
    expect(subscription.closed).toBe(true);
  });

  it('does not send a ticket if the upgrade outlives the ticket', () => {
    watch();
    issue(ticket, 5000);
    const [socket] = TestSocket.instances;
    vi.advanceTimersByTime(5000);
    expect(socket.readyState).toBe(3);
    socket.open();
    expect(socket.sent).toEqual([]);
    expect(received.at(-1)?.type).toBe('reconnecting');
  });

  it('rechecks access with a fresh ticket after a denied handshake', () => {
    const subscription = watch();
    issue();
    const [socket] = TestSocket.instances;
    socket.open();
    const { sub } = socket.sent[0];
    socket.onmessage?.({ data: JSON.stringify({ v: 1, type: 'error', sub, code: 'DENIED' }) });
    vi.advanceTimersByTime(1250);
    expect(received).toEqual([{ type: 'reconnecting', revision: 0 }]);
    http.expectOne(url).flush(null, { status: 410, statusText: 'Gone' });
    expect(received.at(-1)?.type).toBe('ended');
    expect(subscription.closed).toBe(true);
  });

  it.each(['{', '{"v":2,"type":"subscribed"}', new ArrayBuffer(1), 'x'.repeat(4097)])(
    'rejects invalid frames without requesting snapshots %#',
    (data) => {
      watch();
      issue();
      const [socket] = TestSocket.instances;
      socket.open();
      socket.onmessage?.({ data });
      expect(socket.readyState).toBe(3);
      expect(received).toEqual([{ type: 'reconnecting', revision: 0 }]);
    },
  );
});
