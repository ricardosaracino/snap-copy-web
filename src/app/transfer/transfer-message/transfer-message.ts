import { Component, computed, input } from '@angular/core';
import { Message } from '@openng/optimus-ui/message';

@Component({
  host: { class: 'block w-full min-w-0' },
  imports: [Message],
  selector: 'app-transfer-message',
  styleUrl: './transfer-message.scss',
  templateUrl: './transfer-message.html',
})
export class TransferMessage {

  readonly severity = input<'secondary' | 'success' | 'warn' | 'error'>('secondary');

  readonly counts = input<{ completed: number; total: number; failed: number }>();

  protected readonly textSeverity = computed(() => {

    const counts = this.counts();

    if (!counts) {
      return this.severity();
    }

    if (counts.failed > 0) {
      return 'error';
    }

    return counts.total > 0 && counts.completed === counts.total ? 'success' : 'warn';
  });
}
