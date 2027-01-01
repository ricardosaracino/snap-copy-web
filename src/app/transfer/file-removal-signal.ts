import { computed, DestroyRef, inject, Signal, signal } from '@angular/core';

const REMOVAL_DELAY_MS = 1_000;

export type FileRemoval = 'burned' | 'deleted';

interface RemovedRow<T> {
  index: number;
  row: T & { removal: FileRemoval };
  until: number;
}

/** Keep only display metadata for a moment after a file leaves the active transfer. */
export function fileRemovalSignal<T extends object>(
  files: Signal<readonly T[]>,
  filename: (file: T) => string,
  metadata: (file: T) => T,
) {

  const pending = signal<readonly RemovedRow<T>[]>([]);

  let timer: ReturnType<typeof setTimeout> | undefined;

  const rows = computed<readonly (T & { removal?: FileRemoval })[]>(() => {

    const active = files();

    const removed = pending();

    if (!removed.length) {
      return active;
    }

    const names = new Set(active.map(filename));

    const visible = [...active];

    // Undo removals in reverse order. A new upload with the same name takes precedence.
    for (let i = removed.length - 1; i >= 0; i--) {
      const { index, row } = removed[i];

      const name = filename(row);

      if (!names.has(name)) {
        visible.splice(index, 0, row);
        names.add(name);
      }
    }

    return visible;
  });

  function schedule(): void {

    const next = pending()[0];

    if (!next) {
      return;
    }

    timer = setTimeout(() => {

      const now = Date.now();

      pending.update((items) => items.filter(({ until }) => until > now));

      schedule();
    }, next.until - Date.now());
  }

  function show(matches: (file: T) => boolean, removal: FileRemoval): void {

    const active = files();

    const until = Date.now() + REMOVAL_DELAY_MS;

    const batch: RemovedRow<T>[] = [];

    // Take one snapshot per change, in reverse order so the original positions stay valid.
    for (let index = active.length - 1; index >= 0; index--) {
      const file = active[index];

      if (matches(file)) {
        batch.push({ index, row: { ...metadata(file), removal }, until });
      }
    }

    if (!batch.length) {
      return;
    }

    const previous = pending();

    pending.set(previous.concat(batch));

    if (!previous.length) {
      schedule();
    }
  }

  function clear(): void {

    clearTimeout(timer);

    pending.set([]);
  }

  inject(DestroyRef).onDestroy(clear);

  return { rows, show, clear };
}
