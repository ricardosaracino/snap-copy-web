import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, DOCUMENT, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter, fromEvent, Subject, Subscription, take, timeout } from 'rxjs';
import { TransferApi } from '../api/transfer-api';
import { TransferUpdates } from '../api/transfer-expiry';

/** One timer per open transfer. A successful sender operation can extend transfer access. */
export class TransferExpirySignal {

  private readonly api = inject(TransferApi);

  private readonly now = signal(Date.now());

  private readonly ticks = new Subject<number>();

  private offset = 0;

  private deadline = Infinity;

  private nextFileDeadline = Infinity;

  private fileDeadlines = new Map<string, number>();

  private timer?: ReturnType<typeof setTimeout>;

  private check?: Subscription;

  constructor(
    private readonly uuid: () => string,
    private readonly end: (reason: 'expired' | 'unverified') => void,
  ) {

    inject(TransferUpdates)
      .forTransfer(this.api.baseUrl, uuid)
      .pipe(takeUntilDestroyed())
      .subscribe(({ deadline, time }) => {

        if (Number.isFinite(this.deadline) && deadline <= this.deadline) {
          return;
        }

        this.synchronize(deadline, time);
      });

    const document = inject(DOCUMENT);

    fromEvent(document, 'visibilitychange')
      .pipe(takeUntilDestroyed())
      .subscribe(() => {

        if (!document.hidden) {
          this.schedule();
        }
      });

    inject(DestroyRef).onDestroy(() => this.reset());
  }

  reset(): void {

    clearTimeout(this.timer);

    this.check?.unsubscribe();

    this.check = undefined;
    this.deadline = Infinity;
    this.offset = 0;

    this.fileDeadlines.clear();

    this.nextFileDeadline = Infinity;
  }

  // A successful upload adds one deadline without rebuilding the earlier entries.
  watchFile(expiresAt: string | undefined): void {

    if (expiresAt && !this.fileDeadlines.has(expiresAt)) {
      const deadline = Date.parse(expiresAt);

      this.fileDeadlines.set(expiresAt, deadline);

      this.considerDeadline(deadline, this.now());
    }

    this.schedule();
  }

  // A listing or deletion replaces the set. Keep any deadlines shared by remaining files.
  watchFiles(files: readonly { expiresAt: string | undefined }[]): void {

    const deadlines = new Map<string, number>();

    const now = this.now();

    this.nextFileDeadline = Infinity;

    for (const { expiresAt } of files) {
      if (expiresAt && !deadlines.has(expiresAt)) {
        const deadline = this.fileTime(expiresAt);

        deadlines.set(expiresAt, deadline);

        this.considerDeadline(deadline, now);
      }
    }

    this.fileDeadlines = deadlines;
    this.schedule();
  }

  private fileTime(expiresAt: string | undefined): number {

    return expiresAt ? (this.fileDeadlines.get(expiresAt) ?? Date.parse(expiresAt)) : NaN;
  }

  isExpired(expiresAt: string | undefined): boolean {

    return !(this.fileTime(expiresAt) > this.now());
  }

  // Workers use the local clock and may start a queued job after its file expires.
  localDeadline(expiresAt: string): number {

    return this.fileTime(expiresAt) - this.offset;
  }

  // Use the same server-adjusted timer for cancelling requests and releasing preview URLs.
  whenExpired(expiresAt: string) {

    const deadline = this.fileTime(expiresAt);

    return this.ticks.pipe(
      filter((now) => now >= deadline),
      take(1),
    );
  }

  // Timers can be throttled while a tab is hidden. Check again at request time.
  canDownload(expiresAt: string | undefined): boolean {

    const now = Date.now() + this.offset;

    return now < this.deadline && now < this.fileTime(expiresAt);
  }

  private synchronize(deadline: number, time: number): void {

    this.check?.unsubscribe();

    this.check = undefined;
    this.deadline = deadline;
    this.offset = time - Date.now();
    this.schedule();
  }

  private considerDeadline(deadline: number, now: number): void {

    if (deadline > now && deadline < this.nextFileDeadline) {
      this.nextFileDeadline = deadline;
    }
  }

  private schedule(): void {

    clearTimeout(this.timer);

    const now = Date.now() + this.offset;

    // Only a crossed deadline or a backwards clock correction invalidates the cached minimum.
    if (this.nextFileDeadline <= now || now < this.now()) {
      this.nextFileDeadline = Infinity;

      for (const deadline of this.fileDeadlines.values()) {
        this.considerDeadline(deadline, now);
      }
    }

    this.now.set(now);

    this.ticks.next(now);

    const next = Math.min(this.deadline, this.nextFileDeadline);

    if (!Number.isFinite(next)) {
      return;
    }

    if (next <= now) {
      this.recheck();

      return;
    }

    this.timer = setTimeout(() => this.schedule(), Math.min(next - now, 2_147_483_647));
  }

  private recheck(): void {

    if (this.check) {
      return;
    }

    this.check = this.api
      .checkTransfer(this.uuid())
      .pipe(timeout(10_000))
      .subscribe({
        next: ({ deadline, time }) => this.synchronize(deadline, time),
        error: (error: unknown) =>
          this.end(
            error instanceof HttpErrorResponse && error.status === 404 ? 'expired' : 'unverified',
          ),
      });
  }
}
