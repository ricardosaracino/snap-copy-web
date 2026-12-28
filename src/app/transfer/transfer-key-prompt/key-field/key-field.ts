import { Component, ElementRef, input, model, output, viewChild } from '@angular/core';

@Component({
  host: { class: 'relative block' },
  selector: 'app-key-field',
  styleUrl: './key-field.scss',
  templateUrl: './key-field.html',
})
export class KeyField {

  readonly confirmation = input(false);

  readonly disabled = input.required<boolean>();

  readonly invalid = input.required<boolean>();

  readonly visible = model(false);

  readonly blurred = output<void>();

  private readonly control = viewChild.required<ElementRef<HTMLInputElement>>('control');

  // Keep the key in the native field, out of component state.
  get input(): HTMLInputElement {

    return this.control().nativeElement;
  }
}
