import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FilePreview } from './file-preview';

describe('FilePreview', () => {
  let fixture: ComponentFixture<FilePreview>;
  let host: HTMLElement;
  let thumbnail: HTMLImageElement;

  beforeEach(() => {
    vi.useFakeTimers();
    fixture = TestBed.createComponent(FilePreview);
    fixture.componentRef.setInput('src', '/small');
    fixture.componentRef.setInput('largeSrc', '/large');
    fixture.componentRef.setInput('filename', 'Alpine lake.jpg');
    fixture.componentRef.setInput('size', 110592);
    fixture.detectChanges();
    host = fixture.nativeElement;
    thumbnail = host.querySelector('img')!;
  });

  afterEach(() => {
    fixture.destroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function preview(): HTMLImageElement | null {
    return host.querySelector('figure img');
  }

  function pointer(type: 'pointerenter' | 'pointerleave', pointerType = 'mouse'): void {
    thumbnail.dispatchEvent(new PointerEvent(type, { pointerType }));
    fixture.detectChanges();
  }

  function advance(ms: number): void {
    vi.advanceTimersByTime(ms);
    fixture.detectChanges();
  }

  function hover(pointerType = 'mouse'): void {
    pointer('pointerenter', pointerType);
    advance(100);
  }

  it('updates only the preview as a secure thumbnail arrives and falls back to it on hover', () => {
    const source = signal<string | null>(null);
    fixture.componentRef.setInput('src', source.asReadonly());
    fixture.componentRef.setInput('largeSrc', null);
    fixture.detectChanges();
    expect(host.querySelector('img')).toBeNull();

    source.set('blob:decoded');
    fixture.detectChanges();
    thumbnail = host.querySelector('img')!;
    expect(thumbnail.getAttribute('src')).toBe('blob:decoded');
    hover();
    expect(preview()?.getAttribute('src')).toBe('blob:decoded');
    source.set(null);
    fixture.detectChanges();
    expect(host.querySelector('img')).toBeNull();
  });

  it('allows portrait thumbnails to shrink into the square without cropping', () => {
    // The default grid minimum lets a tall image stretch the row beyond the thumbnail.
    expect(thumbnail.classList.contains('min-h-0')).toBe(true);
    expect(thumbnail.classList.contains('object-contain')).toBe(true);
  });

  it('waits 100 ms to open on hover and 200 ms to close after leaving', () => {
    expect(thumbnail.alt).toBe('Preview of Alpine lake.jpg');
    expect(host.hasAttribute('role')).toBe(false);
    expect(host.hasAttribute('tabindex')).toBe(false);
    expect(host.querySelector('button, [role="button"], [aria-expanded]')).toBeNull();
    expect(preview()).toBeNull();

    pointer('pointerenter');
    advance(99);
    expect(preview()).toBeNull();
    advance(1);
    expect(preview()?.getAttribute('src')).toBe('/large');
    expect(preview()?.alt).toBe('Alpine lake.jpg');
    const caption = host.querySelector('figcaption')!;
    expect(caption.textContent).toContain('Alpine lake.jpg');
    expect(caption.textContent).toContain('108 KB');
    expect(caption.textContent).not.toMatch(/Expires|Modified/);

    pointer('pointerleave');
    advance(199);
    expect(preview()).not.toBeNull();
    advance(1);
    expect(preview()).toBeNull();
  });

  it('cancels a brief hover and waits for a full delay on the next entry', () => {
    const measure = vi.spyOn(host, 'getBoundingClientRect');
    pointer('pointerenter');
    advance(90);
    pointer('pointerleave');
    advance(200);
    expect(measure).not.toHaveBeenCalled();
    expect(preview()).toBeNull();

    pointer('pointerenter');
    advance(99);
    expect(preview()).toBeNull();
    advance(1);
    expect(preview()).not.toBeNull();
  });

  it('cancels an opening preview on Escape, scroll or resize', () => {
    pointer('pointerenter');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    advance(100);
    expect(preview()).toBeNull();

    pointer('pointerleave');
    pointer('pointerenter');
    document.body.dispatchEvent(new Event('scroll'));
    advance(100);
    expect(preview()).toBeNull();

    pointer('pointerleave');
    pointer('pointerenter');
    window.dispatchEvent(new Event('resize'));
    advance(100);
    expect(preview()).toBeNull();
  });

  it('cancels the close on re-entry and starts a fresh delay on the next leave', () => {
    hover();
    const enlarged = preview();
    expect(enlarged).not.toBeNull();
    pointer('pointerleave');
    advance(100);
    pointer('pointerenter');
    advance(200);
    expect(preview()).toBe(enlarged);

    pointer('pointerleave');
    advance(200);
    expect(preview()).toBeNull();
  });

  it('only tracks the thumbnail and closes when the pointer moves onto the panel', () => {
    host.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    advance(100);
    expect(preview()).toBeNull();

    hover();
    const enlarged = preview()!;
    expect(enlarged.tabIndex).toBe(-1);
    thumbnail.dispatchEvent(
      new PointerEvent('pointerleave', { pointerType: 'mouse', relatedTarget: enlarged }),
    );
    enlarged.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    advance(200);
    expect(preview()).toBeNull();
  });

  it('ignores touch and clicks whether the preview is open or closed', () => {
    hover('touch');
    thumbnail.click();
    fixture.detectChanges();
    expect(preview()).toBeNull();
    pointer('pointerleave', 'touch');

    hover();
    const enlarged = preview();
    expect(enlarged).not.toBeNull();
    thumbnail.click();
    fixture.detectChanges();
    expect(preview()).toBe(enlarged);
  });

  it('dismisses immediately on Escape during the close delay', () => {
    hover();
    pointer('pointerleave');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(preview()).toBeNull();
  });

  it('anchors the preview to the right within the scrollable area', () => {
    const main = document.createElement('main');
    vi.spyOn(host, 'closest').mockReturnValue(main);
    vi.spyOn(main, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 64, 800, 600));
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(new DOMRect(56, 560, 64, 64));
    hover();

    const panel = host.querySelector<HTMLElement>('.preview')!;
    expect(panel.classList.contains('left-full')).toBe(true);
    expect(panel.style.getPropertyValue('--anchor')).toBe('488px');
    expect(panel.style.height).toBe('584px');
    expect(host.querySelector('figure')?.style.maxHeight).toBe('584px');
  });

  it('opens on keyboard focus and dismisses on Escape without moving focus', () => {
    expect(thumbnail.tabIndex).toBe(0);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    thumbnail.focus();
    fixture.detectChanges();
    expect(preview()).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(preview()).toBeNull();
    expect(document.activeElement).toBe(thumbnail);
  });

  it('dismisses when keyboard focus leaves the thumbnail', () => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    thumbnail.focus();
    fixture.detectChanges();
    expect(preview()).not.toBeNull();
    thumbnail.blur();
    fixture.detectChanges();
    expect(preview()).toBeNull();
  });

  it('dismisses the preview on scroll or resize', () => {
    hover();
    document.body.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(preview()).toBeNull();

    pointer('pointerleave');
    hover();
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    expect(preview()).toBeNull();
  });

  it('falls back to a working thumbnail and retries when its source changes', () => {
    hover();
    preview()!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(preview()?.getAttribute('src')).toBe('/small');
    expect(thumbnail.getAttribute('src')).toBe('/small');
    fixture.componentRef.setInput('largeSrc', '/replacement');
    fixture.detectChanges();
    expect(preview()?.getAttribute('src')).toBe('/replacement');
  });

  it('closes when the thumbnail fails and ignores hover on the fallback icon', () => {
    hover('pen');
    expect(preview()?.getAttribute('src')).toBe('/large');
    thumbnail.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(preview()).toBeNull();
    const icon = host.querySelector('.pi-file')!;
    icon.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    advance(100);
    expect(preview()).toBeNull();
    expect(host.querySelector('[tabindex]')).toBeNull();
  });

  it('dismisses the panel if the file loses both sources', () => {
    hover();
    fixture.componentRef.setInput('src', null);
    fixture.componentRef.setInput('largeSrc', null);
    fixture.detectChanges();
    expect(preview()).toBeNull();
    expect(host.hasAttribute('tabindex')).toBe(false);

    fixture.componentRef.setInput('src', '/replacement');
    fixture.detectChanges();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('/replacement');
    expect(preview()).toBeNull();
  });

  it('uses the small image alone and leaves a non-focusable icon if it fails', () => {
    fixture.componentRef.setInput('largeSrc', null);
    fixture.detectChanges();
    hover();
    expect(preview()?.getAttribute('src')).toBe('/small');
    thumbnail.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(host.querySelector('.pi-file')).not.toBeNull();
    expect(host.querySelector('[tabindex]')).toBeNull();
    expect(preview()).toBeNull();
  });
});
