# Transfer receipts for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/transfer-receipts.md) · [HTTP contract](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md)

Show useful per-file delivery status without claiming an unverified browser save.

The original GET returns `X-Snap-Copy-Claim` in either direction. Keep the token in memory. The claim follows file and transfer availability.

Related handoffs — [Shared WebSockets](websockets.md)

## Delivery requirements

Ship receipts with [burn after download](burn-after-download.md) and [sender recovery](sender-recovery.md).
Inform recipients before download. Count each file UUID once after the app verifies the full original,
decrypts if needed and dispatches the browser download. The browser can still block the request or
let the user cancel. A receipt cannot prove a disk write, identity or viewing.

Show **Transferred** and a transferred count on the sender. Keep the status grant separate from write access. Use `receipt.changed` for private snapshot refresh and `transfer.changed` for listing refresh. Reconcile on reconnect. Keep only the file UUID, time and burn result after consumption, until transfer expiry.

## Integration points

Individual, parallel and sequential downloads share one
[BrowserDownloadProvider](../src/app/download/browser-download.ts) per page. The
[download signal](../src/app/download/download-signal.ts) manages concurrency, claims and confirmation.
The upload view uses a receipt token to refresh results, including after a reload.

## Implementation

1. Require HTTP 200, a matching burn setting, a valid claim and the expected number of bytes. Confirm after successful decryption when required and an uncanceled browser download request. Retry uncertain confirmations with the same token.
2. Release a known claim on pre-dispatch failure or cancellation. Exclude previews. Refresh the sender snapshot on receipt events. Clear the receipt grant on session teardown.

## Acceptance

Check incomplete reads, canceled dispatches, failed decryption and duplicate receipts. Verify
that an uncertain confirmation never starts another browser download.

**Cross-client check [TR](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Web confirms browser dispatch. Clients with direct storage access may observe a later disk write. Keep that distinction clear when comparing receipts.

## Verification

[API client tests](../src/app/api/transfer-api.spec.ts) check a files-only listing. [Reverse Copy tests](../src/app/download/receive-signal.spec.ts) verify private status and receipt updates for QR senders.

[Secure Copy tests](../src/app/secure/secure-session-signal.spec.ts) cover decryption before confirmation.
[Upload tests](../src/app/upload/upload.spec.ts) and [download tests](../src/app/download/download-signal.spec.ts)
exercise sender refresh, cancellation and retries. A local Edge walkthrough checked the file contents
and sender receipts in Standard and Secure Copy. Verify multiple downloads on other target browsers
before release.
