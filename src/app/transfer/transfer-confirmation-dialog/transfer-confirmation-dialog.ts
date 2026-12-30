import { Component, linkedSignal, signal } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';

type TransferConfirmation = {
  readonly opener: EventTarget | null;
  readonly isCurrent: () => boolean;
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

  // A changed list invalidates the prompt, including a click before the next render.
  protected readonly visible = linkedSignal(() => this.prompt()?.isCurrent() ?? false);

  open(prompt: TransferConfirmation): void {

    this.prompt.set(prompt);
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
