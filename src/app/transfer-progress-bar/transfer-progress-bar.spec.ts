import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TransferProgressBar } from './transfer-progress-bar';

describe('TransferProgressBar', () => {
  it('announces loading without a percentage, then follows the active transfer', async () => {
    const fixture = TestBed.createComponent(TransferProgressBar);
    const host: HTMLElement = fixture.nativeElement;
    const bar = () => host.querySelector('[role="progressbar"]')!;
    fixture.componentRef.setInput('label', 'Loading files');
    await fixture.whenStable();
    expect(bar().getAttribute('aria-label')).toBe('Loading files');
    expect(bar().hasAttribute('aria-valuenow')).toBe(false);

    const percent = signal(0);
    fixture.componentRef.setInput('label', 'Overall download progress');
    fixture.componentRef.setInput('progress', percent.asReadonly());
    await fixture.whenStable();
    const active = bar();
    expect(active.getAttribute('aria-label')).toBe('Overall download progress');
    expect(active.getAttribute('aria-valuenow')).toBe('0');

    percent.set(42);
    await fixture.whenStable();
    expect(bar()).toBe(active);
    expect(active.getAttribute('aria-valuenow')).toBe('42');

    fixture.componentRef.setInput('progress', undefined);
    await fixture.whenStable();
    expect(bar().hasAttribute('aria-valuenow')).toBe(false);
  });
});
