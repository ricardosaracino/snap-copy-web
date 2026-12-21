import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { appConfig } from '../../app.config';
import { SupportDialog } from './support-dialog';

describe('SupportDialog', () => {
  let fixture: ComponentFixture<SupportDialog>;
  let http: HttpTestingController;
  let opener: HTMLButtonElement;

  beforeEach(async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    await TestBed.configureTestingModule({
      imports: [SupportDialog],
      providers: [...appConfig.providers, provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(SupportDialog);
    http = TestBed.inject(HttpTestingController);
    opener = document.createElement('button');
    opener.textContent = 'Support';
    document.body.appendChild(opener);
    fixture.componentInstance.hidden.subscribe(() => opener.focus());
    await fixture.whenStable();
  });

  afterEach(() => {
    try {
      http.verify();
    } finally {
      fixture.destroy();
      opener.remove();
      vi.restoreAllMocks();
    }
  });

  function supportDialog(): HTMLElement | null {
    return document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
  }

  function supportInput(
    field: 'from' | 'subject' | 'body',
  ): HTMLInputElement | HTMLTextAreaElement {
    return supportDialog()!.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `#support-${field}`,
    )!;
  }

  function dialogButton(dialog: HTMLElement, label: string): HTMLButtonElement {
    return Array.from(dialog.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === label,
    )!;
  }

  async function openSupport(): Promise<HTMLElement> {
    opener.focus();
    fixture.componentInstance.visible.set(true);
    await fixture.whenStable();
    expect(supportDialog()).not.toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(supportInput('from')));
    return supportDialog()!;
  }

  async function fillSupport(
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

  it.each([
    ['', ''],
    ['', 'A support message'],
    ['A support subject', ''],
    ['   ', 'A support message'],
    ['A support subject', ' \n\t '],
  ])('rejects an incomplete support form (%j, %j)', async (subject, body) => {
    const dialog = await openSupport();
    await fillSupport(subject, body);

    dialogButton(dialog, 'Send email').click();
    await fixture.whenStable();

    expect(window.open).not.toHaveBeenCalled();
    http.expectNone('/api/v2/mail');
    expect(supportDialog()).toBe(dialog);
    expect(document.activeElement).toBe(supportInput(subject.trim() ? 'body' : 'subject'));
    if (!subject.trim()) {
      expect(dialog.querySelector('#support-subject-error')?.textContent?.trim()).toBe(
        'Enter a subject.',
      );
      expect(supportInput('subject').getAttribute('aria-invalid')).toBe('true');
    }
    if (!body.trim()) {
      expect(dialog.querySelector('#support-body-error')?.textContent?.trim()).toBe(
        'Enter a message.',
      );
      expect(supportInput('body').getAttribute('aria-invalid')).toBe('true');
    }
  });

  it.each(['', '   ', 'not-an-email', 'user@', 'one@example.com,two@example.com'])(
    'rejects an invalid reply address %j and focuses the email field',
    async (from) => {
      const dialog = await openSupport();
      await fillSupport('A support subject', 'A support message', from);
      dialogButton(dialog, 'Send email').click();
      await fixture.whenStable();

      http.expectNone('/api/v2/mail');
      expect(supportDialog()).toBe(dialog);
      expect(document.activeElement).toBe(supportInput('from'));
      expect(dialog.querySelector('#support-from-error')?.textContent?.trim()).toBe(
        'Enter a valid email address.',
      );
      expect(supportInput('from').getAttribute('aria-invalid')).toBe('true');
      expect(supportInput('from').getAttribute('aria-describedby')).toBe('support-from-error');
    },
  );

  it('disables editing and dismissal while sending and prevents duplicate submissions', async () => {
    const dialog = await openSupport();
    await fillSupport('A support subject', 'A support message');
    const send = dialogButton(dialog, 'Send email');
    send.click();
    const request = http.expectOne('/api/v2/mail');
    fixture.detectChanges();

    expect(send.disabled).toBe(true);
    expect(send.classList.contains('p-button-loading')).toBe(true);
    expect(dialogButton(dialog, 'Close').disabled).toBe(true);
    expect(dialog.querySelector('[aria-label="Close Support"]')).toBeNull();
    expect(dialog.querySelector('form')?.getAttribute('aria-busy')).toBe('true');
    for (const field of ['from', 'subject', 'body'] as const) {
      expect(supportInput(field).disabled).toBe(true);
    }

    send.click();
    dialog
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    dialogButton(dialog, 'Close').click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    dialog.parentElement!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    fixture.detectChanges();

    expect(supportDialog()).toBe(dialog);
    http.expectNone('/api/v2/mail');
    request.flush({ sent: true });
    await fixture.whenStable();
    expect(supportDialog()).toBeNull();
  });

  it.each([0, 400, 502])(
    'retains form values after %i and allows retrying them unchanged',
    async (status) => {
      const dialog = await openSupport();
      await fillSupport('A support subject', 'A support message');
      dialogButton(dialog, 'Send email').click();
      const request = http.expectOne('/api/v2/mail');
      if (status === 0) {
        request.error(new ProgressEvent('error'));
      } else {
        request.flush({ message: 'Private server detail' }, { status, statusText: 'Failure' });
      }
      await fixture.whenStable();

      http.expectNone('/api/v2/mail');
      expect(supportDialog()).toBe(dialog);
      expect(supportInput('from').value).toBe('user@example.com');
      expect(supportInput('subject').value).toBe('A support subject');
      expect(supportInput('body').value).toBe('A support message');
      expect(dialog.querySelector('#support-send-error')?.textContent?.trim()).toBe(
        status === 400
          ? 'Check your email address, subject, and message, then try again.'
          : 'Could not send your message. Please try again.',
      );
      expect(dialog.querySelector('#support-send-error')?.getAttribute('role')).toBe('alert');
      expect(dialogButton(dialog, 'Send email').disabled).toBe(false);
      expect(dialogButton(dialog, 'Close').disabled).toBe(false);
      for (const field of ['from', 'subject', 'body'] as const) {
        expect(supportInput(field).disabled).toBe(false);
      }

      dialogButton(dialog, 'Send email').click();
      fixture.detectChanges();
      expect(dialog.querySelector('#support-send-error')).toBeNull();
      const retry = http.expectOne('/api/v2/mail');
      expect(retry.request.body).toEqual(request.request.body);
      retry.flush({ sent: true });
      await fixture.whenStable();

      expect(supportDialog()).toBeNull();
    },
  );

  it('clears send errors when dismissed and reopened', async () => {
    const dialog = await openSupport();
    await fillSupport('A support subject', 'A support message');
    dialogButton(dialog, 'Send email').click();
    http.expectOne('/api/v2/mail').error(new ProgressEvent('error'));
    await fixture.whenStable();

    dialogButton(dialog, 'Close').click();
    await fixture.whenStable();
    const reopened = await openSupport();
    expect(reopened.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(supportInput('from').value).toBe('');
    expect(supportInput('subject').value).toBe('');
    expect(supportInput('body').value).toBe('');
  });

  it('cancels an active send when destroyed', async () => {
    const dialog = await openSupport();
    await fillSupport('A support subject', 'A support message');
    dialogButton(dialog, 'Send email').click();
    const request = http.expectOne('/api/v2/mail');
    fixture.destroy();
    await fixture.whenStable();

    expect(request.cancelled).toBe(true);
    expect(supportDialog()).toBeNull();
  });

  it.each(['Close', 'header close', 'Escape', 'backdrop'] as const)(
    'clears the support form and validation when dismissed with %s',
    async (action) => {
      const dialog = await openSupport();
      await fillSupport('', 'A message that should be cleared');
      dialogButton(dialog, 'Send email').click();
      await fixture.whenStable();
      expect(dialog.querySelector('#support-subject-error')).not.toBeNull();

      if (action === 'Close') {
        dialogButton(dialog, 'Close').click();
      } else if (action === 'header close') {
        dialog.querySelector<HTMLButtonElement>('[aria-label="Close Support"]')!.click();
      } else if (action === 'Escape') {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      } else {
        dialog.parentElement!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      }
      await fixture.whenStable();

      expect(supportDialog()).toBeNull();
      expect(document.activeElement).toBe(opener);
      const reopened = await openSupport();
      expect(supportInput('from').value).toBe('');
      expect(supportInput('subject').value).toBe('');
      expect(supportInput('body').value).toBe('');
      expect(reopened.querySelectorAll('[role="alert"]')).toHaveLength(0);
      expect(reopened.querySelector('form')!.classList.contains('ng-submitted')).toBe(false);
      expect(reopened.querySelector('form')!.classList.contains('ng-pristine')).toBe(true);
      expect(supportInput('subject').getAttribute('aria-invalid')).toBe('false');
      expect(supportInput('body').getAttribute('aria-invalid')).toBe('false');
    },
  );
});
