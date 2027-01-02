# Shared WebSockets for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/websockets.md) · [Event protocol](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/WEBSOCKETS.md)

> [TransferEvents](../src/app/transfer/transfer-events.ts) manages Reverse Copy,
> [sender receipts and listing changes](../README.md#sender-recovery-and-receipts).
> [TransferSocket](../src/app/transfer/transfer-socket.ts) shares one connection across
> active subscriptions. Other subscription types remain proposed.
>
> [Download](../src/app/download/download-signal.ts) refreshes sender-created listings in the
> background. Only an initial or manual load shows loading progress. If a download starts
> during refresh, reconcile when it finishes. [Component tests](../src/app/download/download.spec.ts)
> cover burn changes, selection and a download racing a live update.

Use a fresh ticket for each subscription. Reconcile through HTTP after reconnecting.
Visible tabs check receipts and listings after five seconds offline and then every 15 seconds.
Retries do not restart this timer. Reverse Copy checks for the first upload every five seconds
while the QR page is visible. Its file list offers **Refresh**. Hidden tabs suspend automatic
checks and release their subscriptions.

## Integration points

The browser-only service uses the [configured API URL](../src/app/api/api-base-url.ts) and
[event tickets](../src/app/api/event-ticket-api.ts). [Transfer expiry](../src/app/api/transfer-expiry.ts)
reads deadlines from HTTP responses.

## Implementation

1. Request a fresh ticket for each scope and grant. Subscribe only after the socket opens and while the ticket is valid. Skip prerender and keep ticket contents out of logs.
2. The [event protocol](../src/app/transfer/transfer-event-protocol.ts) checks frame size, subscription kind, epoch and revision. It groups changes for 200 ms and delivers subscription and end events immediately.
3. Reconcile through HTTP after subscribing. [Sender receipts](../src/app/upload/upload-signal.ts) and [receive checks](../src/app/download/receive-signal.ts) allow one active request and one pending refresh. Download listings wait for the current batch. Cancel on navigation or relock.

## Acceptance

A rejected socket ticket triggers a fresh HTTP authorization check. Ignore end frames older than the latest revision. Verify both cases with the transfer event tests.

[Socket tests](../src/app/transfer/transfer-events.spec.ts) cover prerendering, shared connections,
scope isolation, reconnects, ticket expiry and visible polling. [Upload tests](../src/app/upload/upload.spec.ts)
cover changes during a slow receipt request and revocation. [Receive tests](../src/app/download/receive-signal.spec.ts)
cover first-file polling in both modes.

Local Edge checks with disposable files covered Standard and Secure uploads, downloads and
Reverse Copy. Closing the sender socket caused one status check on reconnect. Blocking listing
tickets paused checks while hidden. Returning to the tab restored polling, then live burn changes
after the connection recovered.

Local Chromium checks through Nginx verified the compiled API and production web build
with disposable files. Standard and Secure Copy worked in both directions. Downloads
matched the original bytes. Enabling burn on one file updated the recipient view and
confirmation removed just that file. The sender saw three transfers and one burn.
Retrying a simulated 503 saved the failed file. Deleting all files cleared the open
recipient view without a reload.

**Cross-client check [WS](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Connect two clients, commit an upload, disconnect one client and verify recovery with an HTTP snapshot. Reject a reused ticket and an expired grant.
