import { Component, input, model, output } from '@angular/core';
import { Button } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';

@Component({
  imports: [Button, Dialog],
  selector: 'app-information-dialog',
  styleUrl: './information-dialog.scss',
  templateUrl: './information-dialog.html',
})
export class InformationDialog {

  readonly heading = input.required<string>();

  readonly closeLabel = input<string>();

  readonly focusableContent = input(false);

  readonly visible = model.required<boolean>();

  readonly hidden = output<void>();
}
