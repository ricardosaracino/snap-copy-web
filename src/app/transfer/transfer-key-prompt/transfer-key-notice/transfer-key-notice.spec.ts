import { TestBed } from '@angular/core/testing';
import { TransferKeyNotice } from './transfer-key-notice';

describe('TransferKeyNotice', () => {
  it('replaces the loading status with a reload alert inside the same Secure Copy card', () => {
    const fixture = TestBed.createComponent(TransferKeyNotice);
    fixture.componentRef.setInput('state', 'loading');
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const card = element.querySelector('section[aria-label="Secure Copy"]')!;
    expect(card.querySelector('[role="status"]')?.textContent).toContain('Loading Secure Copy');

    fixture.componentRef.setInput('state', 'error');
    fixture.detectChanges();
    expect(card.querySelector('[role="status"]')).toBeNull();
    expect(card.querySelector('[role="alert"]')?.textContent).toContain('Reload the page to try again.');
  });
});
