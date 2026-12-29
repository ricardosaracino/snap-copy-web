import { afterRenderEffect, ElementRef, inject, Signal } from '@angular/core';
import { syncSecureTransferTitle } from '../page-seo';

interface TransferPageState {
  readonly uuid: Signal<string>;
  readonly locked: Signal<boolean>;
  readonly secure: boolean;
}

/** Keep the title and scroll position in sync across routes and key prompts. */
export function syncTransferPage({ uuid, locked, secure }: TransferPageState): void {

  if (secure) {
    syncSecureTransferTitle(locked);
  }

  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  afterRenderEffect({
    write: () => {

      // Reset on a new transfer or lock transition, never on byte progress.
      uuid();

      locked();

      const main = host.closest('main');

      if (main) {
        main.scrollTop = 0;
      }
    },
  });
}
