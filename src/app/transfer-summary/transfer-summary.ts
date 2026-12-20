import { Component, input } from '@angular/core';
import { TransferMessage } from '../transfer-message/transfer-message';

@Component({
  host: { class: 'block w-full min-w-0' },
  imports: [TransferMessage],
  selector: 'app-transfer-summary',
  styleUrl: './transfer-summary.scss',
  templateUrl: './transfer-summary.html',
})
export class TransferSummary {

  readonly action = input.required<'uploaded' | 'downloaded'>();

  readonly completed = input.required<number>();

  readonly total = input.required<number>();

  readonly failed = input.required<number>();

  readonly expired = input.required<number>();

  readonly ignored = input(0);
}
