# Live gallery for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/live-gallery.md) · [Event protocol](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/WEBSOCKETS.md)

> The Web 2.2.0 draft refreshes both [sender-created links](../README.md#sender-recovery-and-receipts)
> and [Reverse Copy](../README.md#reverse-copy). The download signal matches files by UUID,
> preserves unchanged rows and waits for the current batch before applying pending changes.
> Versioned HTTP snapshots remain proposed.

Refresh an open download link using versioned snapshots and transfer events.

Related handoffs — [File UUIDs](file-uuids.md) · [Shared WebSockets](websockets.md)

## Integration points

Reuse the listing and refresh logic in [download-signal.ts](../src/app/download/download-signal.ts).
Keep browser saves in [browser-download.ts](../src/app/download/browser-download.ts) and
server deadlines in [transfer-expiry-signal.ts](../src/app/transfer/transfer-expiry-signal.ts).

## Implementation

1. Within each transfer, merge by file UUID and verify the revision before reusing state. Preserve selected, queued, progress and saved states only for an unchanged revision. Dispose stale object URLs and decrypted preview references.
2. Keep new arrivals outside a running batch. Show an empty waiting state after the final deletion. Save completion callbacks must address the original revision. Delay Secure previews until the session is unlocked.

## Verification

[Signal tests](../src/app/download/download-signal.spec.ts) check row reuse, replacements and
preview cleanup. [Page tests](../src/app/download/download.spec.ts) cover delayed removals,
burn changes during selection and the empty list. Edge checks covered both sharing modes
at desktop and phone widths. Next, verify the proposed revision checks across clients when
versioned snapshots are available.

## Acceptance

Cover route reuse, slow thumbnails, a queued replacement and deletion during save. Verify focus, scroll, live announcements and manual refresh after an upgrade fails.

**Cross-client check [LG](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Add, replace and remove files while one is saving. Preserve progress, selection and scroll for unchanged revisions. Rejoin after a missed event.
