# Reverse Copy for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/reverse-copy.md) · [HTTP contract](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md)

> [Reverse Copy in Web 2.1.0](../README.md#reverse-copy) uses a private upload link with
> a fixed deadline. The comparison code and approval steps below belong to the original proposal.

[QR uploads](../src/app/upload/upload-signal.ts) use the scanned writer for burn and a separate
receipt token from [receive status](../src/app/api/receive-api.ts) for private events and snapshots.
The [receiver](../src/app/download/receive-signal.ts) uses one receive subscription. [Tests](../src/app/download/receive-signal.spec.ts)
cover both modes. A local Edge check confirmed two files, one protected, with matching bytes,
two transfers and one burn in each mode.

Depends on authorized receive scopes and the shared event channel.

Related handoffs — [Shared WebSockets](websockets.md)

## Integration points

Update `src/app/app.routes.ts`, `app.routes.server.ts`, `upload/upload.ts`, `upload/sender-signal.ts`, `download/download.ts` and `transfer/share-dialog`. Preserve normal URL handling.

## Implementation

1. Add Receive to the existing start controls. Show a private waiting view with a QR for `/send/:id#secret` or `/secure/send/:id#secret`. Show expiry, a comparison code and Accept or Reject. Keep the receiver grant out of links.
2. On the phone, parse and scrub the invitation. Stage selection for review before claiming. On acceptance, pass the allocated transfer UUID and grant to the sender before encryption. Skip the ordinary create call for that grant. Start the gallery only after a readable transfer exists.

## Acceptance

Test direct navigation, lost fragments, two scans, a rejected claim and a late secure manifest. Reset must return to a fresh invitation and keep the sender from switching to an unrelated UUID.

**Cross-client check [RC](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Receive two phone files on the PC, reject a second claimant and verify the phone alone can write. A closed invitation cannot publish another file.
