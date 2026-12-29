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
import { TransferIcon } from '../transfer-icon/transfer-icon';
import { TransferMessage } from '../transfer-message/transfer-message';

type ShareTarget =
  { kind: 'upload'; url: string } | { kind: 'download'; uuid: string; secure: boolean };

@Component({
  host: { class: 'inline-flex shrink-0' },
  imports: [Button, Dialog, NgTemplateOutlet, QRCodeComponent, TransferIcon, TransferMessage],
  selector: 'app-share-dialog',
  styleUrl: './share-dialog.scss',
  templateUrl: './share-dialog.html',
})
export class ShareDialog {

  readonly target = input.required<ShareTarget>();

  readonly disabled = input(false);

  readonly loading = input(false);

  readonly cancelReceiving = output<void>();

  protected readonly copyStatus = signal<'copied' | 'failed' | null>(null);

  protected readonly pageTop = signal(0);

  // Close the dialog if the transfer changes or its last available file expires.
  protected readonly visible = linkedSignal({
    source: () => (this.disabled() ? null : this.target()),
    computation: () => false,
  });

  private readonly document = inject(DOCUMENT);

  private copyAttempt = 0;

  private copyTimer?: ReturnType<typeof setTimeout>;

  // Resolve the link only when the QR code is visible, never during prerendering.
  protected readonly url = computed(() => {

    const target = this.target();

    if (target.kind === 'upload') {
      return target.url;
    }

    const path = `${target.secure ? 'secure/' : ''}download/${encodeURIComponent(target.uuid)}`;

    return new URL(path, this.document.baseURI).href;
  });

  constructor() {

    inject(DestroyRef).onDestroy(() => this.resetCopy());
  }

  protected async copyLink(): Promise<void> {

    this.resetCopy();

    const attempt = this.copyAttempt;

    try {

      await navigator.clipboard.writeText(this.url());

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
