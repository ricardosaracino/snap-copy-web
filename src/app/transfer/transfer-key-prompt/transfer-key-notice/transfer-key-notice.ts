import { Component, input } from '@angular/core';
import { TransferMessage } from '../../transfer-message/transfer-message';

@Component({
  selector: 'app-transfer-key-notice',
  host: { class: 'mx-auto block w-full max-w-lg px-5 py-10' },
  imports: [TransferMessage],
  templateUrl: './transfer-key-notice.html',
  styleUrl: './transfer-key-notice.scss',
})
export class TransferKeyNotice {

  readonly state = input.required<'loading' | 'error'>();
}
