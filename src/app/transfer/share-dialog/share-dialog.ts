import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { QRCodeComponent } from 'angularx-qrcode';
import { TransferMessage } from '../transfer-message/transfer-message';

@Component({
  host: { class: 'inline-flex shrink-0' },
  imports: [Button, Dialog, NgTemplateOutlet, QRCodeComponent, TransferMessage],
  selector: 'app-share-dialog',
  styleUrl: './share-dialog.scss',
  templateUrl: './share-dialog.html',
})
export class ShareDialog {

  readonly uuid = input.required<string>();

  readonly uploadLink = input('');

  readonly secure = input(false);

  readonly disabled = input(false);

  readonly loading = input(false);

  readonly cancelReceiving = output<void>();

  protected readonly copyStatus = signal<'copied' | 'failed' | null>(null);

  protected readonly pageTop = signal(0);

  // Close the dialog if the transfer changes or its last available file expires.
  protected readonly visible = linkedSignal({
    source: () => (this.disabled() ? null : this.uuid()),
    computation: () => false,
  });

  private readonly document = inject(DOCUMENT);

  private copyAttempt = 0;

  private copyTimer?: ReturnType<typeof setTimeout>;

  // Only evaluated when the browser opens the QR dialog, never during prerendering.
  protected readonly downloadUrl = computed(
    () =>
      new URL(
        `${this.secure() ? 'secure/' : ''}download/${encodeURIComponent(this.uuid())}`,
        this.document.baseURI,
      ).href,
  );

  constructor() {

    inject(DestroyRef).onDestroy(() => this.resetCopy());
  }

  protected async copyLink(url: string): Promise<void> {

    this.resetCopy();

    const attempt = this.copyAttempt;

    try {

      await navigator.clipboard.writeText(url);

    } catch {

      if (attempt === this.copyAttempt) {
        this.copyStatus.set('failed');
      }

      return;
    }

    if (attempt === this.copyAttempt) {
      this.copyStatus.set('copied');
      this.copyTimer = setTimeout(() => this.copyStatus.set(null), 2000);
    }
  }

  protected resetCopy(): void {

    this.copyAttempt++;

    clearTimeout(this.copyTimer);

    this.copyStatus.set(null);
  }

  protected open(): void {

    // The dialog is attached to the body, while the Receive Files card starts inside main.
    this.pageTop.set(this.document.querySelector('main')?.getBoundingClientRect().top ?? 0);

    this.visible.set(true);
  }
}
