import { ComponentFixture } from '@angular/core/testing';
import { expect, vi } from 'vitest';

export function dialogWithTitle(title: string): HTMLElement | null {
  return (
    Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')).find(
      (dialog) =>
        document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent?.trim() ===
        title,
    ) ?? null
  );
}

export function supportDialog(): HTMLElement | null {
  return dialogWithTitle('Support');
}

export function supportInput(
  field: 'from' | 'subject' | 'body',
): HTMLInputElement | HTMLTextAreaElement {
  return supportDialog()!.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `#support-${field}`,
  )!;
}

export function dialogButton(dialog: HTMLElement, label: string): HTMLButtonElement {
  return Array.from(dialog.querySelectorAll('button')).find(
    (button) => button.textContent?.trim() === label,
  )!;
}

export const dismissalActions = ['Close', 'header close', 'Escape', 'backdrop'] as const;

export function dismissDialog(
  dialog: HTMLElement,
  title: string,
  action: (typeof dismissalActions)[number],
): void {
  if (action === 'Close') {
    dialogButton(dialog, 'Close').click();
  } else if (action === 'header close') {
    dialog.querySelector<HTMLButtonElement>(`[aria-label="Close ${title}"]`)!.click();
  } else if (action === 'Escape') {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  } else {
    dialog.parentElement!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  }
}

export function mockClipboard() {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  return writeText;
}

export function confirmationDialog(): HTMLElement {
  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"][aria-modal="true"]');
  expect(dialog).not.toBeNull();
  return dialog!;
}

export function confirmationButton(label: string): HTMLButtonElement {
  const button = dialogButton(confirmationDialog(), label);
  expect(button).toBeDefined();
  return button;
}

export async function fillSupport(
  fixture: ComponentFixture<unknown>,
  subject: string,
  body: string,
  from = 'user@example.com',
): Promise<void> {
  for (const [field, value] of [
    ['from', from],
    ['subject', subject],
    ['body', body],
  ] as const) {
    const input = supportInput(field);
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  await fixture.whenStable();
}

export async function waitForSupport(fixture: ComponentFixture<unknown>): Promise<HTMLElement> {
  await fixture.whenStable();
  expect(supportDialog()).not.toBeNull();
  await vi.waitFor(() => expect(document.activeElement).toBe(supportInput('from')));
  return supportDialog()!;
}
