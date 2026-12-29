import { TestBed } from '@angular/core/testing';
import { TransferStatus } from './transfer-status';

describe('TransferStatus', () => {
  it.each(['Saved', 'Uploaded'])('shows %s until the file expires', async (label) => {
    const fixture = TestBed.createComponent(TransferStatus);
    const host: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('completed', false);
    fixture.componentRef.setInput('completedLabel', label);
    fixture.componentRef.setInput('failed', false);
    fixture.componentRef.setInput('pendingLabel', 'Waiting');
    await fixture.whenStable();

    const badge = host.querySelector('p-badge')!;
    expect(badge.textContent).toBe('Waiting');
    expect(badge.classList).toContain('bg-transparent');
    expect(badge.classList).toContain('p-badge-lg');
    expect(badge.classList).toContain('font-normal');
    expect(badge.classList).toContain('text-orange-400');

    fixture.componentRef.setInput('completed', true);
    await fixture.whenStable();
    expect(badge.textContent).toBe(label);
    expect(badge.classList).toContain('text-green-400');
    expect(badge.classList).not.toContain('text-orange-400');

    fixture.componentRef.setInput('expired', true);
    await fixture.whenStable();
    expect(badge.textContent).toBe('Expired');
    expect(badge.classList).toContain('text-surface-300');
    expect(badge.classList).not.toContain('text-green-400');
  });
});
