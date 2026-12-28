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

  readonly ignored = input(false);

  readonly failed = input.required<boolean>();

  readonly completed = input.required<boolean>();

  readonly pendingLabel = input<string>();

  protected readonly status = computed(() => {

    if (this.expired()) {
      return 'expired';
    }

    if (this.ignored()) {
      return 'ignored';
    }

    if (this.failed()) {
      return 'failed';
    }

    if (this.completed()) {
      return 'completed';
    }

    return 'pending';
  });
}
