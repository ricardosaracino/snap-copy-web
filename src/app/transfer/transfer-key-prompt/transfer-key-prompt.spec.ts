import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TransferKeyPrompt } from './transfer-key-prompt';

describe('TransferKeyPrompt', () => {
  let fixture: ComponentFixture<TransferKeyPrompt>;
  let element: HTMLElement;
  let input: HTMLInputElement;
  let confirm: HTMLInputElement;
  let submit: HTMLButtonElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(TransferKeyPrompt);
    fixture.componentRef.setInput('transferId', 'first');
    fixture.componentRef.setInput('creating', true);
    fixture.componentRef.setInput('busy', false);
    fixture.componentRef.setInput('error', null);
    await fixture.whenStable();
    element = fixture.nativeElement as HTMLElement;
    input = element.querySelector<HTMLInputElement>('#transfer-key')!;
    confirm = element.querySelector<HTMLInputElement>('#transfer-key-confirm')!;
    submit = element.querySelector<HTMLButtonElement>('[type="submit"]')!;
  });

  async function enter(field: HTMLInputElement, value: string) {
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
  }

  it('labels the prompt with the Secure Copy heading and explains how to use the key', () => {
    const section = element.querySelector('section')!;
    const heading = section.querySelector('h1')!;
    expect(heading.textContent.trim()).toBe('Secure Copy');
    expect(heading.querySelector('.pi-lock')?.getAttribute('aria-hidden')).toBe('true');
    expect(section.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(section.querySelector('a')).toBeNull();
    expect(input.labels?.[0]?.textContent.trim()).toBe('Key');
    expect(confirm.labels?.[0]?.textContent.trim()).toBe('Confirm key');
    const hints = element.querySelectorAll('#' + input.getAttribute('aria-describedby') + ' p');
    expect(Array.from(hints, (hint) => hint.textContent.trim())).toEqual([
      'Your key encrypts your files before upload. Your key stays on this device.',
      'Both fields must match and contain at least 4 characters. ' +
      'We recommend 16 or more characters for stronger protection.',
    ]);
    expect(submit.textContent.trim()).toBe('Continue');
    const cancel = submit.previousElementSibling as HTMLButtonElement;
    expect(cancel.textContent.trim()).toBe('Cancel');
    expect(cancel.type).toBe('button');
    expect(cancel.disabled).toBe(false);
    expect(cancel.classList).toContain('p-button-secondary');
  });

  it('asks password managers to ignore the transfer key form and both key fields', () => {
    expect(input.form?.getAttribute('data-protonpass-ignore')).toBe('true');
    for (const field of [input, confirm]) {
      expect(field.autocomplete).toBe('off');
      expect(field.getAttribute('data-protonpass-ignore')).toBe('true');
      expect(field.getAttribute('data-1p-ignore')).toBe('true');
      expect(field.getAttribute('data-bwignore')).toBe('true');
      expect(field.getAttribute('data-lpignore')).toBe('true');
      expect(field.getAttribute('data-form-type')).toBe('other');
    }
  });

  it('enables Continue only while both key entries match, including after edits and resets', async () => {
    expect(submit.disabled).toBe(true);
    await enter(input, 'café');
    expect(submit.disabled).toBe(true);
    await enter(confirm, 'cafe');
    expect(submit.disabled).toBe(true);
    await enter(confirm, 'cafe\u0301');
    expect(submit.disabled).toBe(false);
    await enter(input, 'cafe');
    expect(submit.disabled).toBe(true);
    await enter(confirm, 'cafe');
    expect(submit.disabled).toBe(false);
    await enter(confirm, '');
    expect(submit.disabled).toBe(true);
    await enter(confirm, 'cafe');
    expect(submit.disabled).toBe(false);

    fixture.componentRef.setInput('transferId', 'second');
    await fixture.whenStable();
    expect(input.value).toBe('');
    expect(confirm.value).toBe('');
    expect(submit.disabled).toBe(true);
  });

  it('explains a mismatch on blur and clears the error while editing', async () => {
    await enter(input, 'first key');
    await enter(confirm, 'second key');
    expect(element.querySelector('[role="alert"]')).toBeNull();
    confirm.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.getAttribute('aria-describedby')).toBe('transfer-key-hint');
    expect(confirm.getAttribute('aria-invalid')).toBe('true');
    expect(confirm.getAttribute('aria-describedby')).toBe('transfer-key-error');
    expect(element.querySelector('[role="alert"]')?.getAttribute('aria-live')).toBe('assertive');
    expect(element.querySelector('#transfer-key-error')?.textContent).toContain('don’t match');
    expect(input.form?.firstElementChild?.id).toBe('transfer-key-error');
    expect(submit.disabled).toBe(true);
    await enter(confirm, 'first key');
    expect(confirm.hasAttribute('aria-invalid')).toBe(false);
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(submit.disabled).toBe(false);
  });

  it('keeps button clicks from triggering a layout shift while confirming a key', async () => {
    await enter(input, 'first key');
    await enter(confirm, 'second key');
    confirm.focus();
    const cancel = submit.previousElementSibling!;
    const eye = element.querySelector('[aria-controls="transfer-key-confirm"] i')!;
    for (const target of [cancel, eye, input]) {
      const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      target.dispatchEvent(press);
      expect(press.defaultPrevented).toBe(target !== input);
    }
    confirm.blur();
    await fixture.whenStable();
    expect(element.querySelector('#transfer-key-error')?.textContent).toContain('don’t match');
  });

  it.each([true, false])(
    'shows transfer errors above the key fields (creating=%s)',
    async (creating) => {
      const message = 'Could not open the transfer.';
      fixture.componentRef.setInput('creating', creating);
      fixture.componentRef.setInput('error', message);
      await fixture.whenStable();
      expect(input.form?.firstElementChild?.id).toBe('transfer-key-error');
      expect(element.querySelector('[role="alert"]')?.textContent.trim()).toBe(message);
    },
  );

  it('keeps Continue disabled and explains invalid lengths for matching keys', async () => {
    for (const key of ['123', '    ', 'é'.repeat(513)]) {
      await enter(input, key);
      await enter(confirm, key);
      expect(submit.disabled).toBe(true);
      expect(element.querySelector('[role="alert"]')?.textContent.trim()).toBe(
        'Use at least 4 characters and at most 1,024 bytes.',
      );
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.getAttribute('aria-describedby')).toBe('transfer-key-hint transfer-key-error');
      expect(confirm.hasAttribute('aria-invalid')).toBe(false);
      expect(confirm.hasAttribute('aria-describedby')).toBe(false);
    }
    await enter(input, '1234');
    await enter(confirm, '1234');
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(submit.disabled).toBe(false);
  });

  it('checks both entries again and clears them immediately on direct form submission', async () => {
    const sent = vi.fn();
    fixture.componentInstance.submitted.subscribe(sent);
    input.value = confirm.value = '123';
    input.form!.requestSubmit();
    expect(input.value).toBe('');
    expect(confirm.value).toBe('');
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('at least 4 characters');
    input.value = 'a long mismatched transfer key';
    confirm.value = 'a different long transfer key';
    input.form!.requestSubmit();
    await fixture.whenStable();
    expect(sent).not.toHaveBeenCalled();
    expect(input.value).toBe('');
    expect(confirm.value).toBe('');
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('The keys didn’t match.');
  });

  it('toggles each field independently and masks both after submitting four characters', async () => {
    const sent = vi.fn();
    fixture.componentInstance.submitted.subscribe(sent);
    const toggle = element.querySelector<HTMLButtonElement>('[aria-controls="transfer-key"]')!;
    const second = element.querySelector<HTMLButtonElement>('[aria-controls="transfer-key-confirm"]')!;
    await enter(input, '1234');
    await enter(confirm, '1234');
    expect(toggle.getAttribute('aria-label')).toBe('Show key');
    expect(toggle.textContent.trim()).toBe('');
    expect(input.type).toBe('password');
    toggle.click();
    await fixture.whenStable();
    expect(toggle.getAttribute('aria-label')).toBe('Hide key');
    expect(input.type).toBe('text');
    expect(confirm.type).toBe('password');
    second.click();
    toggle.click();
    await fixture.whenStable();
    expect(input.type).toBe('password');
    expect(confirm.type).toBe('text');
    expect(sent).not.toHaveBeenCalled();
    submit.click();
    await fixture.whenStable();
    expect(sent).toHaveBeenCalledExactlyOnceWith('1234');
    expect(submit.disabled).toBe(true);
    expect(input.value).toBe('');
    expect(confirm.value).toBe('');
    expect(input.type).toBe('password');
    expect(confirm.type).toBe('password');
  });

  it('generates six words locally and submits only after confirmation', async () => {
    const sent = vi.fn();
    fixture.componentInstance.submitted.subscribe(sent);
    await enter(input, 'previous key');
    await enter(confirm, 'previous key');
    expect(submit.disabled).toBe(false);
    Array.from(element.querySelectorAll('button'))
      .find((button) => button.textContent.trim() === 'Generate passphrase')!
      .click();
    await fixture.whenStable();
    const userSecret = input.value;
    expect(userSecret.split(' ')).toHaveLength(6);
    expect(input.type).toBe('text');
    expect(confirm.value).toBe('');
    expect(submit.disabled).toBe(true);
    await enter(confirm, userSecret);
    expect(submit.disabled).toBe(false);
    submit.click();
    expect(sent).toHaveBeenCalledExactlyOnceWith(userSecret);
    expect(input.value).toBe('');
    expect(confirm.value).toBe('');
    expect(element.innerHTML).not.toContain(userSecret);
  });

  it.each([true, false])(
    'keeps Continue visible and shows a spinner only while busy (creating=%s)',
    async (creating) => {
      fixture.componentRef.setInput('creating', creating);
      await enter(input, 'test key');
      if (creating) {
        await enter(confirm, 'test key');
      }
      expect(submit.classList).toContain('p-button');
      expect(submit.disabled).toBe(false);
      fixture.componentRef.setInput('busy', true);
      await fixture.whenStable();
      expect(submit.textContent.trim()).toBe('Continue');
      expect(submit.disabled).toBe(true);
      expect(submit.getAttribute('aria-busy')).toBe('true');
      expect(submit.querySelector('.pi-spinner.pi-spin')?.getAttribute('aria-hidden')).toBe('true');

      fixture.componentRef.setInput('busy', false);
      await fixture.whenStable();
      expect(submit.textContent.trim()).toBe('Continue');
      expect(submit.disabled).toBe(false);
      expect(submit.getAttribute('aria-busy')).toBe('false');
      expect(submit.querySelector('.pi-spinner')).toBeNull();
    },
  );

  it('requires four characters to unlock without showing a length warning', async () => {
    fixture.componentRef.setInput('creating', false);
    const sent = vi.fn();
    fixture.componentInstance.submitted.subscribe(sent);
    await fixture.whenStable();
    expect(submit.disabled).toBe(true);

    for (const key of ['1', '12', '123', ' 123 ', 'abe\u0301', 'é'.repeat(513)]) {
      await enter(input, key);
      expect(submit.disabled).toBe(true);
      input.form!.requestSubmit();
      await fixture.whenStable();
      expect(sent).not.toHaveBeenCalled();
      expect(input.value).toBe(key);
      expect(element.querySelector('[role="alert"]')).toBeNull();
      expect(input.hasAttribute('aria-invalid')).toBe(false);
      expect(input.getAttribute('aria-describedby')).toBe('transfer-key-hint');
    }

    await enter(input, '1234');
    expect(submit.disabled).toBe(false);
    await enter(input, '123');
    expect(submit.disabled).toBe(true);
    await enter(input, 'cafe\u0301');
    expect(submit.disabled).toBe(false);
    fixture.componentRef.setInput('transferId', 'second');
    await fixture.whenStable();
    expect(input.value).toBe('');
    expect(submit.disabled).toBe(true);
  });

  it('uses one field for unlocking and ignores repeated submissions while busy', async () => {
    fixture.componentRef.setInput('creating', false);
    const sent = vi.fn();
    fixture.componentInstance.submitted.subscribe(sent);
    await fixture.whenStable();
    expect(element.querySelector('h1')?.textContent.trim()).toBe('Secure Copy');
    expect(element.querySelector('a')).toBeNull();
    expect(element.querySelector('#transfer-key-hint')?.textContent.trim()).toBe(
      'Enter the key used to encrypt these files to unlock them. Your key stays on this device.',
    );
    expect(submit.textContent.trim()).toBe('Continue');
    expect(element.textContent).not.toContain('at least 4 characters');
    expect(element.textContent).not.toContain('16 or more characters');
    expect(input.labels?.[0]?.textContent.trim()).toBe('Key');
    expect(element.textContent).not.toContain('Generate passphrase');
    expect(element.textContent).not.toContain('Cancel');
    expect(confirm.disabled).toBe(true);
    await enter(input, '1234');
    submit.click();
    expect(sent).toHaveBeenCalledExactlyOnceWith('1234');
    await fixture.whenStable();
    expect(submit.disabled).toBe(true);
    fixture.componentRef.setInput('busy', true);
    await fixture.whenStable();
    expect(element.textContent).not.toContain('Cancel');
    submit.click();
    expect(sent).toHaveBeenCalledOnce();
    expect(input.disabled).toBe(true);
    expect(confirm.disabled).toBe(true);
  });
});
