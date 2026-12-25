import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { QRCodeComponent } from 'angularx-qrcode';
import { appConfig } from '../../app.config';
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
    fixture.componentRef.setInput('uuid', 'shared group/encoded');
  });

  afterEach(() => {
    fixture.destroy();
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
    fixture.componentRef.setInput('secure', secure);
    const button = await openShare();
    expect(button.title).toBe(secure ? 'Secure Share' : 'Standard Share');
    expect(button.textContent.trim()).toBe(button.title);
    expect(button.querySelector('.pi-share-alt')?.getAttribute('aria-hidden')).toBe('true');
    expect(button.getAttribute('aria-haspopup')).toBe('dialog');

    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
    const heading = dialog.querySelector('h2')!;
    expect(heading.textContent.trim()).toBe('Share Files');
    expect(heading.querySelector('.pi-share-alt')?.getAttribute('aria-hidden')).toBe('true');
    expect(heading.id).toBeTruthy();
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
  });

  it('closes the QR dialog when the link changes or sharing becomes unavailable', async () => {
    await openShare();
    fixture.componentRef.setInput('uuid', 'next-group');
    await fixture.whenStable();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const button = await openShare();
    expect(document.querySelector('[role="dialog"] a')?.textContent).toContain('/download/next-group');
    fixture.componentRef.setInput('disabled', true);
    await fixture.whenStable();
    expect(button.disabled).toBe(true);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('shares a secure path without the transfer key in the link or QR code', async () => {
    vi.spyOn(document, 'baseURI', 'get').mockReturnValue('https://snapcopy.example/');
    fixture.componentRef.setInput('secure', true);
    fixture.componentRef.setInput('uuid', 'shared-group');
    await openShare();
    const link = document.querySelector<HTMLAnchorElement>('[role="dialog"] a')!;
    const qr = fixture.debugElement.query(By.directive(QrCodeStub)).componentInstance as QrCodeStub;
    expect(link.href).toBe('https://snapcopy.example/secure/download/shared-group');
    expect(qr.qrdata()).toBe(link.href);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      'Send the transfer key separately from the link.',
    );
  });

  it('uses the same absolute, encoded URL for the QR code and sharing link', async () => {
    vi.spyOn(document, 'baseURI', 'get').mockReturnValue('https://snapcopy.example/tools/');
    await openShare();

    const url = 'https://snapcopy.example/tools/download/shared%20group%2Fencoded';
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
    const link = dialog.querySelector<HTMLAnchorElement>('a')!;
    const qrCode = fixture.debugElement.query(By.directive(QrCodeStub))
      .componentInstance as QrCodeStub;

    expect(dialog.textContent).not.toContain('transfer key');
    expect(link.href).toBe(url);
    expect(link.textContent?.trim()).toBe(url);
    expect(link.getAttribute('aria-label')).toBe('Open share link in a new tab');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(qrCode.qrdata()).toBe(url);
    expect(dialog.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
      'QR code for the share link',
    );
  });
});
