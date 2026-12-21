import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  InjectionToken,
  input,
  isSignal,
  linkedSignal,
  Signal,
  signal,
} from '@angular/core';
import { SafeUrl } from '@angular/platform-browser';
import { FileMetadata } from '../file-metadata/file-metadata';

const HOVER_OPEN_DELAY_MS = 100;

const HOVER_CLOSE_DELAY_MS = 200;

export type PreviewSource = string | SafeUrl | Signal<string | null> | null;

interface PreviewPlacement {
  host: HTMLElement;
  anchor: number;
  height: number;
}

// Hover and keyboard focus can land on different files. Show only the latest preview.
const ACTIVE_PREVIEW = new InjectionToken('Active file preview', {
  factory: () => signal<PreviewPlacement | null>(null),
});

@Component({
  host: {
    class: 'relative grid size-16 shrink-0 place-items-center rounded-lg bg-surface-800',
  },
  imports: [FileMetadata],
  selector: 'app-file-preview',
  styleUrl: './file-preview.scss',
  templateUrl: './file-preview.html',
})
export class FilePreview {

  readonly filename = input.required<string>();

  readonly size = input.required<number>();

  readonly src = input<PreviewSource>();

  readonly largeSrc = input<string | null>();

  readonly expiresAt = input<string>();

  // A failed preview only affects this thumbnail, and a replacement URL gets a fresh attempt.
  protected readonly thumbnail = linkedSignal(() => {

    const source = this.src();

    return isSignal(source) ? source() : source;
  });

  private readonly large = linkedSignal(this.largeSrc);

  protected readonly previewSrc = computed(() => this.large() || this.thumbnail());

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  private readonly active = inject(ACTIVE_PREVIEW);

  protected readonly panel = computed(() => {

    const active = this.active();

    return active?.host === this.host ? active : null;
  });

  private readonly hoverTimer = signal<ReturnType<typeof setTimeout> | undefined>(undefined);

  constructor() {

    inject(DestroyRef).onDestroy(() => this.close());

    // Escape, scrolling and resizing also cancel a pending hover.
    effect((onCleanup) => {

      if (!this.panel() && this.hoverTimer() === undefined) {
        return;
      }

      if (!this.thumbnail()) {
        this.close();

        return;
      }

      const document = this.host.ownerDocument;

      const controller = new AbortController();

      const { signal } = controller;

      document.addEventListener(
        'keydown',
        (event) => {

          if (event.key === 'Escape') {
            this.close();
          }
        },
        { signal },
      );
      document.addEventListener('scroll', () => this.close(), { capture: true, signal });

      document.defaultView?.addEventListener('resize', () => this.close(), { signal });

      onCleanup(() => controller.abort());
    });
  }

  protected scheduleOpen(): void {

    this.cancelHoverTimer();

    if (!this.panel()) {
      this.hoverTimer.set(setTimeout(() => this.open(), HOVER_OPEN_DELAY_MS));
    }
  }

  protected open(): void {

    this.cancelHoverTimer();

    if (!this.thumbnail() || this.panel()) {
      return;
    }

    const bounds = this.host.getBoundingClientRect();

    const viewport = this.host.closest('main')?.getBoundingClientRect();

    const top = (viewport?.top ?? 0) + 8;

    const bottom = (viewport?.bottom ?? window.innerHeight) - 8;

    this.active.set({ host: this.host, anchor: bounds.top - top, height: bottom - top });
  }

  protected scheduleClose(): void {

    this.cancelHoverTimer();

    if (this.panel()) {
      this.hoverTimer.set(setTimeout(() => this.close(), HOVER_CLOSE_DELAY_MS));
    }
  }

  protected close(): void {

    this.cancelHoverTimer();

    if (this.panel()) {
      this.active.set(null);
    }
  }

  protected previewFailed(): void {

    if (this.large()) {
      this.large.set(null);
    } else {
      this.thumbnail.set(null);
    }
  }

  private cancelHoverTimer(): void {

    clearTimeout(this.hoverTimer());

    this.hoverTimer.set(undefined);
  }
}
