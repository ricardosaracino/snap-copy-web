import { Component, computed, DOCUMENT, inject, input, linkedSignal } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { QRCodeComponent } from 'angularx-qrcode';

@Component({
  host: { class: 'inline-flex shrink-0' },
  imports: [Button, Dialog, QRCodeComponent],
  selector: 'app-share-dialog',
  styleUrl: './share-dialog.scss',
  templateUrl: './share-dialog.html',
})
export class ShareDialog {

  readonly uuid = input.required<string>();

  readonly secure = input(false);

  readonly disabled = input(false);

  readonly loading = input(false);

  // Close the dialog if the transfer changes or its last available file expires.
  protected readonly visible = linkedSignal({
    source: () => (this.disabled() ? null : this.uuid()),
    computation: () => false,
  });

  private readonly document = inject(DOCUMENT);

  // Only evaluated when the browser opens the QR dialog, never during prerendering.
  protected readonly downloadUrl = computed(
    () =>
      new URL(
        `${this.secure() ? 'secure/' : ''}download/${encodeURIComponent(this.uuid())}`,
        this.document.baseURI,
      ).href,
  );
}
