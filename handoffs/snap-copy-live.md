# Snap Copy Live for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/snap-copy-live.md) · [Event protocol](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/WEBSOCKETS.md)

Pair two visible browser sessions and send several reviewed batches.

Reuse the invitation mechanism and authenticated event connection.

Related handoffs — [Shared WebSockets](websockets.md) · [Reverse Copy](reverse-copy.md)

## Integration points

Compose a pair state service with the shared socket, the existing upload and download signals and their separate Standard or Secure providers.

## Implementation

1. Show Pair, a single-use QR, matching approval codes and an end action. Require both approvals and expose remaining time. Keep member grants in memory.
2. Prepare each outgoing batch as a fresh transfer. Offer its read reference privately. Keep incoming and outgoing actions independent and recover unseen offers from a snapshot after reconnect.

## Acceptance

Try two tabs, reload with a lost grant, unlink mid-send and receive while uploading. Verify closing the pair clears pending offers without resetting unrelated file transfers.

**Cross-client check [PL](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Approve two devices once, send in both directions, reconnect one and reject a third device. Ending the session stops new offers.
