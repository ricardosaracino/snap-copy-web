import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { SendSupportEmailRequest } from '../api/api.models';
import { EmailApi } from '../api/email-api';

export interface EmailSignal {
  readonly sending: Signal<boolean>;
  readonly error: Signal<string | null>;

  /** Resolves false for a failed, cancelled, or overlapping attempt. */
  send(request: SendSupportEmailRequest): Promise<boolean>;

  /** Clears feedback when idle. */
  reset(): void;
}

interface EmailState {
  readonly sending: boolean;
  readonly error: string | null;
}

/** Create in a component injection context. Sends once per attempt, without automatic retries. */
export function emailSignal(): EmailSignal {

  const api = inject(EmailApi);

  const destroyRef = inject(DestroyRef);

  const initialState: EmailState = { sending: false, error: null };

  const state = signal(initialState);

  destroyRef.onDestroy(() => state.set(initialState));

  async function send(request: SendSupportEmailRequest): Promise<boolean> {

    if (destroyRef.destroyed || state().sending) {
      return false;
    }

    state.set({ sending: true, error: null });

    try {

      const response = await firstValueFrom(
        api.sendSupportEmail(request).pipe(takeUntilDestroyed(destroyRef)),
      );

      if (response?.sent !== true) {
        throw new Error('The email response did not confirm acceptance.');
      }

      state.set(initialState);

      return !destroyRef.destroyed;

    } catch (error: unknown) {

      if (!destroyRef.destroyed) {
        state.set({
          sending: false,
          error:
            error instanceof HttpErrorResponse && error.status === 400
              ? 'Check your email address, subject, and message, then try again.'
              : 'Could not send your message. Please try again.',
        });
      }

      return false;
    }
  }

  function reset(): void {

    if (!destroyRef.destroyed && !state().sending) {
      state.set(initialState);
    }
  }

  return {
    sending: computed(() => state().sending),
    error: computed(() => state().error),
    send,
    reset,
  };
}
