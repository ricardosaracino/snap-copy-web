import { DecimalPipe } from '@angular/common';
import { Component, effect, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonDirective } from '@openng/optimus-ui/button';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import {
  encodeUserSecret,
  MAX_USER_SECRET_BYTES,
  MIN_USER_SECRET_LENGTH,
} from '../../secure/secure-types';
import { TransferIcon } from '../transfer-icon/transfer-icon';
import { TransferMessage } from '../transfer-message/transfer-message';
import { KeyField } from './key-field/key-field';

type KeyValidation = 'length' | 'mismatch' | 'submittedMismatch';

@Component({
  selector: 'app-transfer-key-prompt',
  host: {
    class: 'mx-auto block max-w-lg px-5 py-10',
    '(window:pagehide)': 'clear()',
  },
  imports: [ButtonDirective, DecimalPipe, KeyField, RouterLink, TransferIcon, TransferMessage],
  templateUrl: './transfer-key-prompt.html',
  styleUrl: './transfer-key-prompt.scss',
})
export class TransferKeyPrompt {

  readonly creating = input(false);

  readonly receiving = input(false);

  readonly busy = input.required<boolean>();

  readonly error = input.required<string | null>();

  readonly transferId = input.required<string>();

  readonly submitted = output<string>();

  protected readonly minimumKeyLength = MIN_USER_SECRET_LENGTH;

  protected readonly maximumKeyBytes = MAX_USER_SECRET_BYTES;

  protected readonly visible = signal(false);

  protected readonly confirmationVisible = signal(false);

  protected readonly canContinue = signal(false);

  protected readonly validation = signal<KeyValidation | null>(null);

  private readonly form = viewChild.required<ElementRef<HTMLFormElement>>('prompt');

  constructor() {

    effect(() => {

      this.transferId();

      this.clear();
    });
  }

  protected clear(): void {

    this.form().nativeElement.reset();

    this.visible.set(false);

    this.confirmationVisible.set(false);

    this.canContinue.set(false);

    this.validation.set(null);
  }

  protected updateKey(userSecret: string, confirmation: string, finished = false): void {

    const matches = !this.creating() || this.keysMatch(userSecret, confirmation);

    const valid = matches && this.validKey(userSecret);

    this.canContinue.set(valid);

    if (this.creating() && matches && userSecret && !valid) {
      this.validation.set('length');
    } else if (!matches && finished && confirmation) {
      this.validation.set('mismatch');
    } else {
      this.validation.set(null);
    }
  }

  protected keepConfirmationFocus(event: MouseEvent, confirmation: HTMLInputElement): void {

    // A mismatch shown on blur can move the button before the click completes.
    if (
      confirmation.matches(':focus') &&
      event.target instanceof Element &&
      event.target.closest('button')
    ) {
      event.preventDefault();
    }
  }

  protected generate(userSecretInput: HTMLInputElement): void {

    // The English list has exactly 2048 entries. Each index uses 11 independent random bits.
    const random = crypto.getRandomValues(new Uint16Array(6));

    this.clear();

    userSecretInput.value = Array.from(random, (value) => wordlist[value & 2047]).join(' ');

    this.visible.set(true);

    userSecretInput.focus();
    userSecretInput.select();
  }

  protected submit(
    event: Event,
    userSecretInput: HTMLInputElement,
    confirmation: HTMLInputElement,
  ): void {

    event.preventDefault();

    const userSecret = userSecretInput.value;

    if (this.busy()) {
      return;
    }

    const valid = this.validKey(userSecret);

    if (!this.creating() && !valid) {
      this.canContinue.set(false);

      return;
    }

    const matches = !this.creating() || this.keysMatch(userSecret, confirmation.value);

    this.clear();

    if (!valid || !matches) {
      this.validation.set(valid ? 'submittedMismatch' : 'length');
      userSecretInput.focus();

      return;
    }

    this.submitted.emit(userSecret);
  }

  private keysMatch(userSecret: string, confirmation: string): boolean {

    return userSecret.normalize('NFC') === confirmation.normalize('NFC');
  }

  private validKey(userSecret: string): boolean {

    if (!userSecret) {
      return false;
    }

    try {

      encodeUserSecret(userSecret).fill(0);

      return true;

    } catch {

      return false;
    }
  }
}
