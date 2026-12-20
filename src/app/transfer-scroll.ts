import { afterRenderEffect, ElementRef, inject, Signal } from '@angular/core';

/** The shell keeps the same scrolling main element across routes and key prompts. */
export function resetTransferScroll(uuid: Signal<string>, locked: Signal<boolean>): void {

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
