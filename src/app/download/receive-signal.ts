import { isPlatformBrowser } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { finalize, Subscription, timer } from 'rxjs';
import { ReceiveApi } from '../api/receive-api';
import { TransferApi } from '../api/transfer-api';
import { canUseUploadLink, receiveAccessEnded } from '../transfer/receive-access';
import { isDisconnected, TransferEvents } from '../transfer/transfer-events';
import type { DownloadSignal } from './download-signal';

export function receiveSignal(downloads: DownloadSignal) {

  const api = inject(ReceiveApi, { optional: true });

  return api ? receiveFiles(api, downloads) : null;
}

function receiveFiles(api: ReceiveApi, downloads: DownloadSignal) {

  const document = inject(DOCUMENT);

  const router = inject(Router);

  const events = inject(TransferEvents);

  const transfer = inject(TransferApi);

  const destroyRef = inject(DestroyRef);

  const uploadLink = signal<string | null>(null);

  const deadline = signal(0);

  const pendingListing = signal<boolean | null>(null);

  const closed = signal(false);

  const stopping = signal(false);

  const checking = signal(false);

  const offline = signal(false);

  const error = signal<'unavailable' | 'create' | 'refresh' | 'stop' | null>(null);

  const canRefresh = computed(() => !closed() && !checking() && !stopping() && !!deadline());

  const needsRefresh = computed(() => offline() || error() === 'refresh');

  const lifetime = new Subscription();

  let uuid = '';
  let writeToken = '';
  let readable = false;
  let pending = false;
  let check: Subscription | undefined;

  function close(): void {

    lifetime.unsubscribe();

    check?.unsubscribe();

    writeToken = '';

    uploadLink.set(null);

    closed.set(true);

    checking.set(false);

    stopping.set(false);

    error.set(null);
  }

  // Coalesce notifications while a listing or download is active. Keep the latest result.
  effect(() => {

    const available = pendingListing();

    if (available === null || downloads.loading() || downloads.queuing()) {
      return;
    }

    pendingListing.set(null);

    untracked(() => {

      // Preserve the final burn receipt when its removal makes the inbox empty.
      if ((available || downloads.burned()) && downloads.uuid() === uuid) {
        downloads.refresh();
      } else {
        downloads.changeUuid(available ? uuid : '');
      }
    });
  });

  function showFiles(available: boolean): void {

    readable = available;

    pendingListing.set(available);

    if (readable) {
      uploadLink.set(null);
    }
  }

  // Ending write access leaves downloads available unless the whole transfer was deleted.
  function remoteClose(): void {

    close();

    if (readable) {
      transfer
        .checkTransfer(uuid)
        .pipe(takeUntilDestroyed(destroyRef))
        .subscribe({
          error: (cause: unknown) => {

            if (cause instanceof HttpErrorResponse && cause.status === 404) {
              showFiles(false);
            }
          },
        });
    }
  }

  function failed(cause: unknown, action: 'refresh' | 'stop'): void {

    if (receiveAccessEnded(cause)) {
      remoteClose();
    } else {
      error.set(action);
    }
  }

  // Keep one request in flight and check again for any changes received during it.
  function refresh(): void {

    if (!writeToken || stopping()) {
      return;
    }

    if (checking()) {
      pending = true;

      return;
    }

    pending = false;

    checking.set(true);

    check = api.check(uuid, writeToken).subscribe({
      next: ({ readable }) => {

        showFiles(readable);

        if (error() === 'refresh') {
          error.set(null);
        }
      },
      error: (cause: unknown) => {

        failed(cause, 'refresh');

        checked();
      },
      complete: checked,
    });
  }

  function checked(): void {

    checking.set(false);

    if (pending) {
      refresh();
    }
  }

  function stop(): void {

    if (!writeToken || stopping()) {
      return;
    }

    stopping.set(true);

    check?.unsubscribe();

    checking.set(false);

    api
      .stop(uuid, writeToken)
      .pipe(
        finalize(() => {

          // Only leave an empty transfer. A file may have arrived while closing writes.
          if (closed() && !readable && !destroyRef.destroyed) {
            void router.navigateByUrl('/');
          }
        }),
      )
      .subscribe({
        next: (readable) => {

          // Include any file that finished before the server closed writes.
          showFiles(readable);

          close();
        },
        error: (cause: unknown) => {

          stopping.set(false);

          failed(cause, 'stop');

          refresh();
        },
      });
  }

  function leave(): void {

    if (writeToken && !stopping()) {
      api.stop(uuid, writeToken).subscribe({ error: () => undefined });
    }

    close();
  }

  destroyRef.onDestroy(leave);

  // While waiting for the first file, recover silently if live updates are unavailable.
  effect((onCleanup) => {

    if (closed() || downloads.uuid() || !needsRefresh()) {
      return;
    }

    const fallback = events.pollWhileVisible('receive').subscribe(() => {

      if (canRefresh()) {
        refresh();
      }
    });

    onCleanup(() => fallback.unsubscribe());
  });

  function watch(): void {

    const changes = events.watch({ kind: 'receive', id: uuid, mode: api.mode, writeToken });

    lifetime.add(
      changes.subscribe((event) => {

        const { type } = event;

        offline.set(isDisconnected(event));

        if (type === 'ended' && !stopping()) {
          remoteClose();
        } else if (type === 'snapshot' || type === 'changed') {
          refresh();
        }
      }),
    );
  }

  if (isPlatformBrowser(inject(PLATFORM_ID)) && canUseUploadLink(document)) {
    lifetime.add(
      api.create().subscribe({
        next: (created) => {

          uuid = created.uuid;

          writeToken = created.writeToken;

          deadline.set(created.deadline);

          const path = (api.mode === 'secure' ? 'secure/' : '') + 'send/' + uuid + '#' + writeToken;

          uploadLink.set(new URL(path, document.baseURI).href);

          lifetime.add(timer(new Date(created.deadline)).subscribe(close));

          watch();
        },
        error: () => {

          close();

          error.set('create');
        },
      }),
    );
  } else {
    close();
    error.set('unavailable');
  }

  return {
    uploadLink: uploadLink.asReadonly(),
    deadline: deadline.asReadonly(),
    closed: closed.asReadonly(),
    needsRefresh,
    canRefresh,
    stopping: stopping.asReadonly(),
    error: error.asReadonly(),
    canRestart: computed(() => closed() && error() !== 'unavailable'),
    refresh,
    stop,
    leave,
    restart: () => router.navigateByUrl(api.mode === 'secure' ? '/secure/receive' : '/receive'),
  };
}
