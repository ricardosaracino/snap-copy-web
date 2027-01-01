# Shared WebSockets for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/websockets.md) · [Event protocol](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/WEBSOCKETS.md)

> [TransferEvents](../src/app/transfer/transfer-events.ts) shares one browser connection
> across Reverse Copy, [sender receipts and listing changes](../README.md#sender-recovery-and-receipts).
> Other subscription types remain proposed.
>
> [Download](../src/app/download/download-signal.ts) refreshes sender-created listings in the
> background. Only an initial or manual load shows loading progress. If a download starts
> during refresh, reconcile when it finishes. [Component tests](../src/app/download/download.spec.ts)
> cover burn changes, selection and a download racing a live update.

Use a fresh ticket for each subscription. Reconcile through HTTP after reconnecting.
When the socket is offline or reconnecting, receipt and gallery watchers request a snapshot
after five seconds and then every 15 seconds. Reverse Copy checks for the first upload
every five seconds while the QR page is visible. Its file list offers **Refresh**.

## Integration points

The browser-only service uses the [configured API URL](../src/app/api/api-base-url.ts) and
[event tickets](../src/app/api/event-ticket-api.ts). [Transfer expiry](../src/app/api/transfer-expiry.ts)
reads deadlines from HTTP responses.

## Implementation

1. Request a short-lived ticket for each active scope over HTTPS and share the connection. Validate frames centrally. Never create a socket during prerender or log ticket contents.
2. Subscribe before fetching a snapshot. Coalesce duplicate changes, fence late responses by subscription and cancel on navigation or relock. Restore once on foreground. Keep Refresh available after bounded retries.

## Acceptance

Use fake timers and a fake transport for SSR, blocked upgrades, route reuse, duplicate subscriptions, rapid mode changes and expiry. Check CSP and the development proxy.

**Cross-client check [WS](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Connect two clients, commit an upload, disconnect one client and verify recovery with an HTTP snapshot. Reject a reused ticket and an expired grant.
