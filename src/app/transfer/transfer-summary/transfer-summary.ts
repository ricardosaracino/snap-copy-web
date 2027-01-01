import { LowerCasePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { TransferMessage } from '../transfer-message/transfer-message';
import type { CompletedLabel } from '../transfer-status/transfer-status';

@Component({
  host: { class: 'block w-full min-w-0' },
  imports: [LowerCasePipe, TransferMessage],
  selector: 'app-transfer-summary',
  styleUrl: './transfer-summary.scss',
  templateUrl: './transfer-summary.html',
})
export class TransferSummary {

  readonly completedLabel = input.required<CompletedLabel>();

  readonly completed = input.required<number>();

  readonly total = input.required<number>();

  readonly failed = input.required<number>();

  readonly expired = input.required<number>();

  readonly transferred = input<number>();

  readonly burning = input(0);

  readonly burned = input(0);

  readonly ignored = input(0);
}
