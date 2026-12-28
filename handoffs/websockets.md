# Shared WebSockets for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/websockets.md) · [Event protocol](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/WEBSOCKETS.md)

> [Web 2.1.0](../README.md#architecture) loads the shared
> [TransferEvents service](../src/app/transfer/transfer-events.ts) with the download route.
> Reverse Copy uses it for receiving. The broader rollout below is a proposal.

Keep active Angular views current without polling.

Implement the shared transport before enabling any live views.

## Integration points

Provide one browser-only connection service in `src/app/app.config.ts`. Use `api/api-base-url.ts` for the public endpoint and leave `api/transfer-expiry.ts` responsible for deadlines.

## Implementation

1. Request a short-lived ticket for each active scope over HTTPS and share the connection. Validate frames centrally. Never create a socket during prerender or log ticket contents.
2. Subscribe before fetching a snapshot. Coalesce duplicate changes, fence late responses by subscription and cancel on navigation or relock. Restore once on foreground. Keep Refresh available after bounded retries.

## Acceptance

Use fake timers and a fake transport for SSR, blocked upgrades, route reuse, duplicate subscriptions, rapid mode changes and expiry. Check CSP and the development proxy.

**Cross-client check [WS](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Connect two clients, commit an upload, disconnect one client and verify recovery with an HTTP snapshot. Reject a reused ticket and an expired grant.
