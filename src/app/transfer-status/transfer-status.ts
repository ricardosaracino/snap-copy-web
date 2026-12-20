import { Component, computed, input } from '@angular/core';
import { Badge } from '@openng/optimus-ui/badge';

@Component({
  host: { class: 'inline-flex' },
  imports: [Badge],
  selector: 'app-transfer-status',
  styleUrl: './transfer-status.scss',
  templateUrl: './transfer-status.html',
})
export class TransferStatus {

  readonly expired = input(false);

  readonly unverified = input(false);

  readonly ignored = input(false);

  readonly failed = input.required<boolean>();

  readonly completed = input.required<boolean>();

  readonly completedLabel = input('Completed');

  readonly pendingLabel = input('Pending');

  protected readonly status = computed(() => {

    if (this.expired()) {
      return { label: 'Expired', color: 'text-surface-300' };
    }

    if (this.unverified()) {
      return { label: 'Unable to verify', color: 'text-orange-400' };
    }

    if (this.ignored()) {
      return { label: 'Ignored', color: 'text-surface-300' };
    }

    if (this.failed()) {
      return { label: 'Failed', color: 'text-red-400' };
    }

    if (this.completed()) {
      return { label: this.completedLabel(), color: 'text-green-400' };
    }

    return { label: this.pendingLabel(), color: 'text-orange-400' };
  });
}
