# Burn after download for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/burn-after-download.md) · [HTTP contract](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md)

Let senders remove a shared file when the recipient’s app requests a browser download.

Depends on the receipt contract and server-enforced exclusive claims.

Related handoffs — [Transfer receipts](transfer-receipts.md)

## Delivery requirements

Burn starts off in both directions, including [Reverse Copy](reverse-copy.md). **Burn all** changes every eligible file. Each flame changes only its own file.
Queue changes in order and leave other controls available while one flame updates. Downloads show
a read-only flame beside the status. Warn before download that a blocked or canceled browser save
can still consume the file.

Show **Burning** in the pending colour while confirming the claim. After confirmation, clear
the preview and remove the file from active transfers immediately. Show **Burned** in red
on the disabled row for one second, then hide it. Keep the totals visible. Never delete a local copy.

Show **Deleted** in red for the same interval after a successful delete or when a refreshed
listing drops an unexpired file. A listing alone cannot confirm a burn. Skip this feedback for
replacements, local queue removals and failed requests. Leave the upload flame visible on
every row and disable it when the setting cannot change, including after transfer.

## Integration points

[Upload](../src/app/upload/upload-signal.ts) owns burn settings.
[Download](../src/app/download/download-signal.ts) checks the original response and
[requests a browser download](../src/app/download/browser-download.ts). Live settings update
without showing a progress bar or disabling the recipient’s controls.
[File removal](../src/app/transfer/file-removal-signal.ts) keeps the display delay separate
from the active queues on both pages.

## Implementation

1. Send `X-Snap-Copy-Burn: 1` only on protected uploads. Require an explicit `burn` boolean on every file. If the GET flag differs from the listing, release the claim and refresh.
2. Check the original response and byte count, then decrypt Secure Copy files. Release the claim on failure or cancellation before dispatch. Confirm only after the browser download request. Retry uncertain confirmations with the same token.

## Acceptance

Test a short response, failed decryption, canceled dispatch, partial batches and duplicate confirmation. Never bypass the claim with a direct URL.

**Cross-client check [BA](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Race two readers, abort one, confirm a retry and replay the old confirmation after a replacement. Only the confirmed revision becomes unavailable.

## Verification

[Upload tests](../src/app/upload/upload.spec.ts) cover consecutive selections, overlapping
flame changes and multiple burned files in one receipt snapshot. The
[shared removal signal](../src/app/transfer/file-removal-signal.ts) keeps the brief row labels
in their original positions without holding file data or previews. [Download tests](../src/app/download/download-signal.spec.ts) cover claim release
and confirmation retries. [Download page tests](../src/app/download/download.spec.ts) check
the delay and disabled controls. A two-tab Edge walkthrough with disposable Standard and
Secure files verified both labels, the one-second delay, totals and the downloaded bytes.
Before release, check browser download permissions and reconnects on the other target browsers.
