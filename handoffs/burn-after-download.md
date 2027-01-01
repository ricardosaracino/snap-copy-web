# Burn after download for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/burn-after-download.md) · [HTTP contract](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md)

Offer burn only for supported transfers with a confirmable destination.

Depends on the receipt contract and server-enforced exclusive claims.

Related handoffs — [Transfer receipts](transfer-receipts.md)

## Delivery requirements

Burn defaults off. A sender can toggle **Burn all** and individual fire icons. Apply the setting before publication for queued files. Lock changes during a claim. Explain that only a confirmed save removes the server copy. Unsupported clients must decline protected originals.

After saving, use **Burning** in the pending colour and show burning and burned counts. Retry an uncertain confirmation with the same claim. Once deletion is confirmed, remove the row and preview on both sides. Keep the totals and completion summary even for an empty list. Never delete the saved destination.

## Integration points

Use the existing upload settings and `download/download-provider.ts` choice. The current browser download manager fallback cannot attest to a completed disk write.

## Implementation

1. Opt in at creation and enforce the per-file setting on upload and subsequent edits. Before claiming, check for a supported save path and obtain permission from a user gesture. Explain when another client or destination is required.
2. On successful verified close, acknowledge once. Show confirmation pending if the reply is lost. Release failed claims. Remove only the consumed row and preview after an authoritative result.

## Acceptance

Test unsupported browsers, failed writes, partial batches, retries and replacement during a save. Do not fall back to the direct public URL for a protected item.

**Cross-client check [BA](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Race two readers, abort one, confirm a retry and replay the old confirmation after a replacement. Only the confirmed revision becomes unavailable.
