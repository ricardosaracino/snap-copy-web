import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, inject, PLATFORM_ID, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, EMPTY } from 'rxjs';
import { EnvironmentApi, PublicEnvironment } from '../api/environment-api';

/** Optional display settings shared by all routes in this browser session. */
@Service()
export class EnvironmentSettings {

  private readonly api = inject(EnvironmentApi);

  private readonly destroyRef = inject(DestroyRef);

  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly settings = signal<PublicEnvironment | null>(null);

  readonly current = this.settings.asReadonly();

  private started = false;

  load(): void {

    if (!this.browser || this.started) {
      return;
    }

    this.started = true;

    this.api
      .getEnvironment()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        catchError(() => EMPTY),
      )
      .subscribe((value) => {

        if (!value) {
          return;
        }

        const { maxFileBytes, maxFilesPerTransfer, maxTransferBytes, uploadRetentionMinutes } =
          value;

        const fields = [
          maxFileBytes,
          maxFilesPerTransfer,
          maxTransferBytes,
          uploadRetentionMinutes,
        ];

        if (fields.every((field) => Number.isSafeInteger(field) && field > 0)) {
          this.settings.set({
            maxFileBytes,
            maxFilesPerTransfer,
            maxTransferBytes,
            uploadRetentionMinutes,
          });
        }
      });
  }
}
