import { Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { ConfirmationService } from '@openng/optimus-ui/api';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import NoSleepApp from 'no-sleep-app';
import { FileDetails } from '../files/file-details/file-details';
import { syncSecureTransferTitle } from '../page-seo';
import { TransferKeyPrompt } from '../transfer/transfer-key-prompt/transfer-key-prompt';
import { TransferMessage } from '../transfer/transfer-message/transfer-message';
import { TransferProgressBar } from '../transfer/transfer-progress-bar/transfer-progress-bar';
import { resetTransferScroll } from '../transfer/transfer-scroll';
import { TransferStatus } from '../transfer/transfer-status/transfer-status';
import { TransferSummary } from '../transfer/transfer-summary/transfer-summary';
import { DownloadConfirmationDialog } from './download-confirmation-dialog/download-confirmation-dialog';
import { downloadSignal } from './download-signal';

@Component({
  host: {
    class: 'group flex min-h-full flex-col',
    // Hide the outgoing gallery immediately while its child components finish animating.
    '[attr.data-locked]': 'downloads.locked() || null',
    '(window:pagehide)': 'downloads.secure && downloads.lock()',
  },
  imports: [
    Button,
    Card,
    DownloadConfirmationDialog,
    FileDetails,
    TransferKeyPrompt,
    TransferMessage,
    TransferProgressBar,
    TransferStatus,
    TransferSummary,
  ],
  providers: [ConfirmationService],
  selector: 'app-download',
  styleUrl: './download.scss',
  templateUrl: './download.html',
})
export class Download {

  private readonly route = inject(ActivatedRoute);

  protected readonly uuid = signal(this.route.snapshot.paramMap.get('uuid')!);

  protected readonly downloads = downloadSignal(this.uuid());

  protected readonly hasStartedBatch = signal(false);

  private readonly confirmation = inject(ConfirmationService);

  private readonly destroyRef = inject(DestroyRef);

  private readonly noSleep = signal<NoSleepApp | null>(null);

  constructor() {

    resetTransferScroll(this.uuid, this.downloads.locked);

    if (this.downloads.secure) {
      syncSecureTransferTitle(this.downloads.locked);
    }

    this.destroyRef.onDestroy(() => this.stopNoSleep());

    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {

      const uuid = params.get('uuid')!;

      if (this.uuid() !== uuid) {
        this.resetBatch();
        this.uuid.set(uuid);
        this.downloads.changeUuid(uuid);
      }
    });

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

  protected onDownloadAll(): void {

    if (!this.hasStartedBatch()) {
      this.startDownloadBatch();

      return;
    }

    const count = this.downloads.selectedCount();

    if (!this.downloads.canDownloadAll()) {
      return;
    }

    this.confirmation.confirm({
      header: 'Download selected files again?',
      message: `This will download ${count} selected ${count === 1 ? 'file' : 'files'} again, including files already downloaded.`,
      acceptLabel: 'Download again',
      rejectLabel: 'Cancel',
      rejectButtonProps: { autofocus: true },
      accept: () => this.startDownloadBatch(),
    });
  }

  protected startDownloadBatch(retryFailed = false): void {

    if (
      this.destroyRef.destroyed ||
      !(retryFailed ? this.downloads.canRetry() : this.downloads.canDownloadAll())
    ) {
      return;
    }

    this.stopNoSleep();

    void this.preventSleep();

    if (retryFailed) {
      this.downloads.retryFailed();
    } else {
      this.hasStartedBatch.set(true);
      this.downloads.downloadAll();
    }
  }

  private resetBatch(): void {

    this.confirmation.close();

    this.hasStartedBatch.set(false);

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
