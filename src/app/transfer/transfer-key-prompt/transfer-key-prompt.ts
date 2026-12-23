import { Component, effect, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonDirective } from '@openng/optimus-ui/button';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import {
  encodeUserSecret,
  MAX_USER_SECRET_BYTES,
  MIN_USER_SECRET_LENGTH,
} from '../../secure/secure-types';
import { TransferMessage } from '../transfer-message/transfer-message';
import { KeyField } from './key-field/key-field';

interface KeyValidation {
  field: 'key' | 'confirmation';
  message: string;
}

@Component({
  selector: 'app-transfer-key-prompt',
  host: {
    class: 'mx-auto block max-w-lg px-5 py-10',
    '(window:pagehide)': 'clear()',
  },
  imports: [ButtonDirective, KeyField, RouterLink, TransferMessage],
  templateUrl: './transfer-key-prompt.html',
  styleUrl: './transfer-key-prompt.scss',
})
export class TransferKeyPrompt {

  readonly creating = input(false);

  readonly busy = input.required<boolean>();

  readonly error = input.required<string | null>();

  readonly transferId = input.required<string>();

  readonly submitted = output<string>();

  protected readonly minimumKeyLength = MIN_USER_SECRET_LENGTH;

  protected readonly visible = signal(false);

  protected readonly confirmationVisible = signal(false);

  protected readonly confirmed = signal(false);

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

    this.confirmed.set(false);

    this.validation.set(null);
  }

  protected updateConfirmation(userSecret: string, confirmation: string, finished = false): void {

    if (!this.creating()) {
      this.validation.set(null);

      return;
    }

    const matches = userSecret !== '' && this.keysMatch(userSecret, confirmation);

    const error = matches ? this.keyError(userSecret) : null;

    if (error) {
      this.validation.set({ field: 'key', message: error });
    } else if (!matches && finished && confirmation) {
      this.validation.set({ field: 'confirmation', message: 'The keys don’t match.' });
    } else {
      this.validation.set(null);
    }

    this.confirmed.set(matches && !error);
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

    const matches = this.keysMatch(userSecret, confirmation.value);

    this.clear();

    if (this.busy()) {
      return;
    }

    const error = this.keyError(userSecret);

    if (error || (this.creating() && !matches)) {
      this.validation.set(
        error
          ? { field: 'key', message: error }
          : { field: 'confirmation', message: 'The keys didn’t match. Try again.' },
      );
      userSecretInput.focus();

      return;
    }

    this.submitted.emit(userSecret);
  }

  private keysMatch(userSecret: string, confirmation: string): boolean {

    return userSecret.normalize('NFC') === confirmation.normalize('NFC');
  }

  private keyError(userSecret: string): string | null {

    try {

      encodeUserSecret(userSecret).fill(0);

      return null;

    } catch {

      const limit = MAX_USER_SECRET_BYTES.toLocaleString('en-US');

      return `Use at least ${MIN_USER_SECRET_LENGTH} characters and at most ${limit} bytes.`;
    }
  }
}
