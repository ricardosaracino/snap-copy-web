import { TestBed } from '@angular/core/testing';
import { TransferStatus } from './transfer-status';

describe('TransferStatus', () => {
  it('keeps the uploader labels and text colors on a large gray badge', async () => {
    const fixture = TestBed.createComponent(TransferStatus);
    const host: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('completed', false);
    fixture.componentRef.setInput('failed', false);
    fixture.componentRef.setInput('pendingLabel', 'Waiting');
    fixture.componentRef.setInput('completedLabel', 'Uploaded');
    await fixture.whenStable();

    const badge = host.querySelector('p-badge')!;
    expect(badge.textContent).toBe('Waiting');
    expect(badge.classList).toContain('bg-surface-800');
    expect(badge.classList).toContain('p-badge-lg');
    expect(badge.classList).toContain('font-normal');
    expect(badge.classList).toContain('text-orange-400');

    fixture.componentRef.setInput('completed', true);
    await fixture.whenStable();
    expect(badge.textContent).toBe('Uploaded');
    expect(badge.classList).toContain('text-green-400');
    expect(badge.classList).not.toContain('text-orange-400');

    fixture.componentRef.setInput('unverified', true);
    await fixture.whenStable();
    expect(badge.textContent).toBe('Unable to verify');
    expect(badge.classList).toContain('text-orange-400');
    expect(badge.classList).not.toContain('text-green-400');
  });
});
