import { DatePipe } from '@angular/common';
import { Component, input, model, output } from '@angular/core';
import { version } from '../../../../package.json';
import { InformationDialog } from '../information-dialog/information-dialog';

@Component({
  imports: [DatePipe, InformationDialog],
  selector: 'app-about-dialog',
  styleUrl: './about-dialog.scss',
  templateUrl: './about-dialog.html',
})
export class AboutDialog {

  readonly year = input.required<number>();

  readonly visible = model(false);

  readonly hidden = output<void>();

  protected readonly buildTimestamp = __SNAP_COPY_BUILD_TIMESTAMP__;

  protected readonly version = version;
}
