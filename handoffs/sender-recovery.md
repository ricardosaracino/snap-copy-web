# Sender recovery for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/sender-recovery.md) · [HTTP contract](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md)

## Goal

Keep the transfer editable across reloads until it expires. Share only the recipient link.
A sender link grants full control, including deletion, and may remain in browser history.

## Implementation

[Upload](../src/app/upload/upload.ts) replaces the sender address with a transfer UUID and
`#uploadToken=<token>` when it receives the first grant and after each successful redemption.
Web sends this value as `recoveryToken` in the API request body.
The [sender signal](../src/app/upload/sender-signal.ts) exchanges the token for new write,
receipt and recovery tokens. A previous address stops working. The [upload signal](../src/app/upload/upload-signal.ts)
restores file metadata, burn choices and receipts from the private status endpoint. Sender
actions continue with the new writer on the same transfer. Retry a failed status request
with the new credentials. If a completed rotation response is lost, the spent link cannot
be reused. Never put sender credentials in download links or QR codes.

Secure Copy requires the original key to unlock the existing manifest in the worker.
The [shared preview loader](../src/app/files/file-previews.ts) uses thumbnail references from
sender status. It decrypts Secure Copy thumbnails in the worker after unlocking. Reopening
a transfer restores available thumbnails without fetching the recipient listing or originals.
Queued uploads and keys stay in memory and cannot survive a reload.
Reverse Copy keeps its separate upload link. Reopening a sender link leaves expiry unchanged.

## Verification

[API client tests](../src/app/api/transfer-api.spec.ts) reject incomplete sender credentials.
[Upload tests](../src/app/upload/upload.spec.ts) check the private fragment and manual sharing.
Uploads, retries and restored transfers leave the share dialog closed.
[Upload recovery tests](../src/app/upload/upload-recovery.spec.ts) cover both modes, spent links,
snapshot retries, local key retries and restored thumbnails. Local Edge checks with disposable
images verified previews before and after reload, including rows marked **Transferred**.
The same checks covered manual sharing, burn, receipts and deletion.
Before release run [RCV](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)
against the current API through the deployed proxy. This change is unreleased.
