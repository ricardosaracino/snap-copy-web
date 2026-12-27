# Strip metadata for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/strip-metadata.md) · [Privacy](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/PRIVACY.md)

Remove tested image metadata locally before uploading or encrypting.

Needs a shared fixture set and a tested format allowlist.

## Integration points

Insert one preprocessing step before `src/app/upload/sender-signal.ts` prepares its payload. Reuse one result in the local preview, encrypted preview and retry path.

## Implementation

1. Process a bounded copy off the UI thread. Normalize orientation, preserve tested colour output and verify allowed output tags. Recalculate type, filename and size against public settings.
2. Show changed, unsupported and failed items separately. Require an explicit original-file choice after failure. Invalidate transformed and encrypted caches on edits and release blobs at reset.

## Acceptance

Test large dimensions, unsupported animation, a rotated JPEG, a PNG text chunk, a retry and a Secure preview. Inspect received bytes and confirm no original was uploaded by mistake.

**Cross-client check [SM](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Use a rotated GPS-tagged JPEG, PNG and an unsupported file. Inspect outbound bytes and preview tags. Verify originals are intact and failures require a decision.
