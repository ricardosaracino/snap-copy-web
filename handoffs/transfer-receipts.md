# Transfer receipts for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/transfer-receipts.md) · [HTTP contract](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md)

Show useful per-file delivery status without claiming an unverified browser save.

Requires revision-bound delivery claims and private sender status.

Related handoffs — [Shared WebSockets](websockets.md)

## Delivery requirements

Deliver receipts together with [burn after download](burn-after-download.md) and [sender recovery](sender-recovery.md). Inform recipients before saving. Count each file UUID once after a complete original response and a client report of successful verification, write and close. Never count a preview, browser dispatch, cancellation or failed save. A receipt cannot prove identity or viewing.

Show **Transferred** and a transferred count on the sender. Keep the status grant separate from write access. Use `receipt.changed` for private snapshot refresh and `transfer.changed` for listing refresh. Reconcile on reconnect. Keep only the file UUID, time and burn result after consumption, until transfer expiry.

## Integration points

Separate `src/app/download/folder-download.ts` from `browser-download.ts` evidence. Expose sender results through the upload view and an independent read-only grant.

## Implementation

1. Explain receipt visibility before the recipient proceeds. Confirm a claim only after verified decryption and a successful destination write and close. Retry uncertain acknowledgements with the same key.
2. Keep the sender status at Uploaded for browser dispatch, cancellation or failure. Refresh only the private sender snapshot on receipt events. Clear the receipt grant on session teardown.

## Acceptance

Mock a failed close, a picker cancellation, a late HTTP error and duplicate receipts. Verify browser-only downloads never show Transferred.

**Cross-client check [TR](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Distinguish save success, download-manager dispatch, failed decryption, interrupted write and duplicate confirmation. Only one verified client acknowledgement counts.
