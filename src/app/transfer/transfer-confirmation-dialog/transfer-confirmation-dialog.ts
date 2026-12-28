import { Component, signal } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';

type TransferConfirmation = {
  readonly opener: EventTarget | null;
  readonly accept: () => void;
} & (
  | { readonly action: 'remove' | 'delete'; readonly filename: string }
  | { readonly action: 'delete-all'; readonly count: number; readonly uploaded: number }
  | { readonly action: 'download-again'; readonly count: number }
);

@Component({
  imports: [Button, Dialog],
  selector: 'app-transfer-confirmation-dialog',
  styleUrl: './transfer-confirmation-dialog.scss',
  templateUrl: './transfer-confirmation-dialog.html',
})
export class TransferConfirmationDialog {

  protected readonly prompt = signal<TransferConfirmation | null>(null);

  protected readonly visible = signal(false);

  open(prompt: TransferConfirmation): void {

    this.prompt.set(prompt);

    this.visible.set(true);
  }

  close(): void {

    this.visible.set(false);
  }

  protected accept(): void {

    if (this.visible()) {
      this.close();
      this.prompt()?.accept();
    }
  }

  protected onHide(): void {

    const opener = this.prompt()?.opener;

    this.prompt.set(null);

    if (opener instanceof HTMLElement) {
      opener.focus();
    }
  }
}
