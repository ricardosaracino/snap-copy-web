import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { QRCodeComponent } from 'angularx-qrcode';
import { appConfig } from '../../app.config';
import { dialogButton, mockClipboard } from '../../dialogs/test/dialog';
import { ShareDialog } from './share-dialog';

// Test the dialog's QR inputs without invoking the library's browser-only renderer.
@Component({
  // eslint-disable-next-line @angular-eslint/component-selector -- Match the replaced library component.
  selector: 'qrcode',
  template: '',
})
class QrCodeStub {
  readonly qrdata = input.required<string>();
  readonly width = input.required<number>();
  readonly elementType = input.required<string>();
}

describe('ShareDialog', () => {
  let fixture: ComponentFixture<ShareDialog>;

  function setDownload(secure = false, uuid = 'shared group/encoded') {
    fixture.componentRef.setInput('target', { kind: 'download', uuid, secure });
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ShareDialog],
      providers: appConfig.providers,
    })
      .overrideComponent(ShareDialog, {
        remove: { imports: [QRCodeComponent] },
        add: { imports: [QrCodeStub] },
      })
      .compileComponents();
    fixture = TestBed.createComponent(ShareDialog);
    setDownload();
  });

  afterEach(() => {
    fixture.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function openShare(): Promise<HTMLButtonElement> {
    await fixture.whenStable();
    const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
    button.click();
    await fixture.whenStable();
    return button;
  }

  it('defers the download URL and QR code while closed, including during prerendering', async () => {
    const baseUri = vi.spyOn(document, 'baseURI', 'get').mockReturnValue('about:blank');

    await fixture.whenStable();

    expect(baseUri).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(fixture.debugElement.query(By.directive(QrCodeStub))).toBeNull();
  });

  it.each([false, true])('labels the share button and QR dialog (secure=%s)', async (secure) => {
    setDownload(secure);
    const button = await openShare();
    expect(button.title).toBe(secure ? 'Secure share' : 'Standard share');
    expect(button.textContent.trim()).toBe(button.title);
    expect(button.querySelector('.pi-share-alt')?.getAttribute('aria-hidden')).toBe('true');
    expect(button.getAttribute('aria-haspopup')).toBe('dialog');

    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
    const heading = dialog.querySelector('h2')!;
    expect(heading.textContent.trim()).toBe('Share Files');
    const icon = heading.querySelector(secure ? 'svg' : '.pi-share-alt');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(heading.id).toBeTruthy();
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
    const qr = dialog.querySelector('[role="img"]')!;
    expect(qr.previousElementSibling).toBeNull();
    expect(dialog.querySelector('a')).toBeNull();
    expect(dialog.textContent).not.toContain('/download/');
    const cancel = dialogButton(dialog, 'Cancel');
    const copy = dialogButton(dialog, 'Copy link');
    expect(cancel.closest('p-button')?.nextElementSibling).toBe(copy.closest('p-button'));
    expect(cancel.classList.contains('p-button-secondary')).toBe(true);
  });

  it('closes the QR dialog when the link changes or sharing becomes unavailable', async () => {
    await openShare();
    setDownload(false, 'next-group');
    await fixture.whenStable();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const button = await openShare();
    const qr = fixture.debugElement.query(By.directive(QrCodeStub)).componentInstance as QrCodeStub;
    expect(qr.qrdata()).toContain('/download/next-group');
    fixture.componentRef.setInput('disabled', true);
    await fixture.whenStable();
    expect(button.disabled).toBe(true);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('shares a secure path without the transfer key in the link or QR code', async () => {
    vi.spyOn(document, 'baseURI', 'get').mockReturnValue('https://snapcopy.example/');
    setDownload(true, 'shared-group');
    await openShare();
    const writeText = mockClipboard();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    dialogButton(dialog, 'Copy link').click();
    const qr = fixture.debugElement.query(By.directive(QrCodeStub)).componentInstance as QrCodeStub;
    expect(qr.qrdata()).toBe('https://snapcopy.example/secure/download/shared-group');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(qr.qrdata());
    expect(dialog.textContent).toContain('Send the transfer key separately from the link.');
  });

  it('copies the exact QR code URL on request and briefly confirms success', async () => {
    vi.spyOn(document, 'baseURI', 'get').mockReturnValue('https://snapcopy.example/tools/');
    const writeText = mockClipboard();
    await openShare();

    const url = 'https://snapcopy.example/tools/download/shared%20group%2Fencoded';
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
    const qrCode = fixture.debugElement.query(By.directive(QrCodeStub))
      .componentInstance as QrCodeStub;

    expect(dialog.textContent).not.toContain('transfer key');
    expect(writeText).not.toHaveBeenCalled();
    expect(qrCode.qrdata()).toBe(url);
    expect(dialog.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
      'QR code for the share link',
    );
    vi.useFakeTimers();
    const copy = dialogButton(dialog, 'Copy link');
    copy.click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(url);
    expect(copy.textContent.trim()).toBe('Copied');
    await vi.advanceTimersByTimeAsync(2000);
    fixture.detectChanges();
    expect(copy.textContent.trim()).toBe('Copy link');
  });

  it('keeps the QR code available and allows retry when clipboard access fails', async () => {
    await openShare();
    const writeText = mockClipboard().mockRejectedValueOnce(new Error('Denied'));
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const copy = dialogButton(dialog, 'Copy link');
    copy.click();
    await fixture.whenStable();
    const error = dialog.querySelector('[role="alert"]')!;
    expect(error.textContent).toContain('Could not copy');
    expect(error.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dialog.querySelector('qrcode')).not.toBeNull();
    expect(copy.textContent.trim()).toBe('Copy link');
    copy.click();
    await fixture.whenStable();
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(copy.textContent.trim()).toBe('Copied');
    expect(dialog.querySelector('[role="alert"]')).toBeNull();
  });

  it('ignores clipboard results from a previous opening', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    mockClipboard().mockReturnValueOnce(pending);
    const trigger = await openShare();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    dialogButton(dialog, 'Copy link').click();
    dialogButton(dialog, 'Cancel').click();
    await fixture.whenStable();
    expect(document.activeElement).toBe(trigger);
    await openShare();
    finish();
    await fixture.whenStable();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Copy link');
  });
});
