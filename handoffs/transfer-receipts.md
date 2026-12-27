# Transfer receipts for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/transfer-receipts.md) · [HTTP contract](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md)

Show useful per-file delivery status without claiming an unverified browser save.

Requires revision-bound delivery claims and private sender status.

Related handoffs — [Shared WebSockets](websockets.md)

## Integration points

Separate `src/app/download/folder-download.ts` from `browser-download.ts` evidence. Expose sender results through the upload view and an independent read-only grant.

## Implementation

1. Explain receipt visibility before the recipient proceeds. Confirm a claim only after verified decryption and a successful destination write and close. Retry uncertain acknowledgements with the same key.
2. Show No confirmation for browser dispatch, cancellation or failure. Refresh only the private sender snapshot on receipt events. Clear the receipt grant on session teardown.

## Acceptance

Mock a failed close, a picker cancellation, a late HTTP error and duplicate receipts. Verify browser-only downloads never show Save confirmed.

**Cross-client check [TR](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Distinguish save success, download-manager dispatch, failed decryption, interrupted write and duplicate confirmation. Only one verified client acknowledgement counts.
