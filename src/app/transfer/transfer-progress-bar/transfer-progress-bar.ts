import { Component, input, Signal } from '@angular/core';
import { ProgressBar } from '@openng/optimus-ui/progressbar';

@Component({
  host: {
    class: 'sticky top-0 z-10 block',
  },
  imports: [ProgressBar],
  selector: 'app-transfer-progress-bar',
  styleUrl: './transfer-progress-bar.scss',
  templateUrl: './transfer-progress-bar.html',
})
export class TransferProgressBar {

  readonly label = input.required<string>();

  // Read byte updates here so they don't trigger a check of every file row.
  readonly progress = input<Signal<number>>();
}
