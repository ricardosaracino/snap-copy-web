# Live gallery for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/live-gallery.md) · [Event protocol](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/WEBSOCKETS.md)

Refresh the visible download list without rebuilding the current batch.

Requires versioned snapshots and transfer events.

Related handoffs — [File UUIDs](file-uuids.md) · [Shared WebSockets](websockets.md)

## Integration points

In `src/app/download/download-signal.ts` separate the guarded initial load from a refresh method. Retain `download-provider.ts` and `transfer/transfer-expiry-signal.ts`.

## Implementation

1. Within each transfer, merge by file UUID and verify the revision before reusing state. Preserve selected, queued, progress and saved states only for an unchanged revision. Dispose stale object URLs and decrypted preview references.
2. Keep new arrivals outside a running batch. Show an empty waiting state after the final deletion. Save completion callbacks must address the original revision. Delay Secure previews until the session is unlocked.

## Acceptance

Cover route reuse, slow thumbnails, a queued replacement and deletion during save. Verify focus, scroll, live announcements and manual refresh after an upgrade fails.

**Cross-client check [LG](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Add, replace and remove files while one is saving. Preserve progress, selection and scroll for unchanged revisions. Rejoin after a missed event.
