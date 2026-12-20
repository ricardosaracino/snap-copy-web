import { Component, computed, ElementRef, input, model, output, viewChild } from '@angular/core';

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

  protected readonly fieldId = computed(() =>
    this.confirmation() ? 'transfer-key-confirm' : 'transfer-key',
  );

  protected readonly description = computed(() => {

    const error = this.invalid() ? 'transfer-key-error' : null;

    if (this.confirmation()) {
      return error;
    }

    return error ? 'transfer-key-hint transfer-key-error' : 'transfer-key-hint';
  });

  private readonly control = viewChild.required<ElementRef<HTMLInputElement>>('control');

  // Keep the key in the native field, out of component state.
  get input(): HTMLInputElement {

    return this.control().nativeElement;
  }
}
