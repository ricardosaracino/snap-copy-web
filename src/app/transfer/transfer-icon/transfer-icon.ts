import { Component, input } from '@angular/core';

@Component({
  host: { class: 'flex shrink-0 items-center justify-center' },
  selector: 'app-transfer-icon',
  styleUrl: './transfer-icon.scss',
  templateUrl: './transfer-icon.html',
})
export class TransferIcon {

  readonly icon = input.required<string>();
}
