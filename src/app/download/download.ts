import { DatePipe } from '@angular/common';
import { Component, DestroyRef, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import NoSleepApp from 'no-sleep-app';
import { isTransferId } from '../api/api.models';
import { FileDetails } from '../files/file-details/file-details';
import { ShareDialog } from '../transfer/share-dialog/share-dialog';
import { TransferConfirmationDialog } from '../transfer/transfer-confirmation-dialog/transfer-confirmation-dialog';
import { TransferIcon } from '../transfer/transfer-icon/transfer-icon';
import { TransferKeyPrompt } from '../transfer/transfer-key-prompt/transfer-key-prompt';
import { TransferMessage } from '../transfer/transfer-message/transfer-message';
import { syncTransferPage } from '../transfer/transfer-page';
import { TransferProgressBar } from '../transfer/transfer-progress-bar/transfer-progress-bar';
import { TransferStatus } from '../transfer/transfer-status/transfer-status';
import { TransferSummary } from '../transfer/transfer-summary/transfer-summary';
import { DownloadAction, DownloadMode, downloadSignal } from './download-signal';
import { receiveSignal } from './receive-signal';

function downloadId(value: string | null): string {

  return isTransferId(value) ? value.toLowerCase() : '';
}

@Component({
  host: {
    class: 'group flex min-h-full flex-col',
    // Hide the outgoing gallery immediately while its child components finish animating.
    '[attr.data-locked]': 'downloads.locked() || null',
    '(window:pagehide)': 'receive?.leave(); downloads.secure && downloads.lock()',
  },
  imports: [
    Button,
    Card,
    DatePipe,
    FileDetails,
    ShareDialog,
    TransferConfirmationDialog,
    TransferIcon,
    TransferKeyPrompt,
    TransferMessage,
    TransferProgressBar,
    TransferStatus,
    TransferSummary,
  ],
  selector: 'app-download',
  styleUrl: './download.scss',
  templateUrl: './download.html',
})
export class Download {

  private readonly route = inject(ActivatedRoute);

  protected readonly downloads = downloadSignal(
    downloadId(this.route.snapshot.paramMap.get('uuid')),
  );

  protected readonly uuid = this.downloads.uuid;

  protected readonly receive = receiveSignal(this.downloads);

  private readonly confirmation = viewChild(TransferConfirmationDialog);

  private readonly destroyRef = inject(DestroyRef);

  private readonly noSleep = signal<NoSleepApp | null>(null);

  constructor() {

    syncTransferPage(this.downloads);

    this.destroyRef.onDestroy(() => this.stopNoSleep());

    if (!this.receive) {
      this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {

        const uuid = downloadId(params.get('uuid'));

        if (this.uuid() !== uuid) {
          this.resetBatch();
          this.downloads.changeUuid(uuid);
        }
      });
    }

    effect(() => {

      if (this.downloads.locked()) {
        this.resetBatch();

        return;
      }

      if (this.noSleep() && !this.downloads.queuing()) {
        this.stopNoSleep();
      }
    });
  }

  protected onDownloadAll(event: Event, mode: DownloadMode): void {

    if (!this.downloads.canDownloadAll()) {
      return;
    }

    if (!this.downloads.confirmDownloadAll()) {
      this.startDownloadBatch(mode);

      return;
    }

    const files = this.downloads.files();

    this.confirmation()?.open({
      action: 'download-again',
      count: this.downloads.selectedCount(),
      opener: event.currentTarget,
      isCurrent: () => files === this.downloads.files(),
      accept: () => this.startDownloadBatch(mode, 'repeat'),
    });
  }

  protected startDownloadBatch(
    action: DownloadAction,
    selection: 'remaining' | 'repeat' = 'remaining',
  ): void {

    if (
      this.destroyRef.destroyed ||
      !(action === 'retry' ? this.downloads.canRetry() : this.downloads.canDownloadAll())
    ) {
      return;
    }

    this.stopNoSleep();

    void this.preventSleep();

    if (action === 'retry') {
      this.downloads.retryFailed();
    } else {
      this.downloads.downloadAll(action, selection);
    }
  }

  private resetBatch(): void {

    this.confirmation()?.close();

    this.stopNoSleep();
  }

  private async preventSleep(): Promise<void> {

    try {

      const noSleep = new NoSleepApp({ strategy: 'wakeLock' in navigator ? 'wakeLock' : 'video' });

      this.noSleep.set(noSleep);

      await noSleep.enable();

      // A pending wake lock can resolve after navigation or after a shorter batch.
      if (this.noSleep() !== noSleep) {
        noSleep.disable();
      }

    } catch {
      // Downloads still work if the browser cannot start the video or acquire the lock.
    }
  }

  private stopNoSleep(): void {

    const active = this.noSleep();

    this.noSleep.set(null);

    active?.disable();
  }
}
