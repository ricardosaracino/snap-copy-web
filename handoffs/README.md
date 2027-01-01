# Snap Copy Web handoffs

[Lifecycle and status definitions](../AGENTS.md#handoff-lifecycle)

Status describes the linked scope on `main`. Confirm deployment or store availability separately.

The receiving screen uses a shared connection, a private upload link and UUID-based refresh. Approval codes, other subscriptions and continuous updates for ordinary download links remain proposed.

[Shared proposal](https://github.com/ricardosaracino/snap-copy-proposal) · [Roadmap](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/ROADMAP.md) · [All projects](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/README.md) · [Acceptance tests](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md)

The original proposals were based on [main at f291a33](https://github.com/ricardosaracino/snap-copy-web/tree/f291a33ce4fb40a781660c8ddfd93aff07f36fc8).
Web 2.1.0 introduced Reverse Copy and live updates for receivers. Web 2.1.2 uses file UUIDs.
The handoffs distinguish the [current Web behavior](../README.md#application-behavior) from
proposed extensions and cross-client acceptance tests.

Keep the current Angular components, signals and shared providers wherever possible. The browser serves as the first receiver and fallback sender for phones without an app.

| Handoff                                       | Status      | Outcome                                                                             | Test |
| --------------------------------------------- | ----------- | ----------------------------------------------------------------------------------- | ---- |
| [File UUIDs](file-uuids.md)                   | Implemented | Use file UUIDs for requests, gallery rows and deletion.                             | DB   |
| [Shared WebSockets](websockets.md)            | Partial     | Keep active Angular views current without polling.                                  | WS   |
| [Reverse Copy](reverse-copy.md)               | Partial     | Let a PC receive files from a phone using the existing upload and download screens. | RC   |
| [Live gallery](live-gallery.md)               | Partial     | Refresh the visible download list without rebuilding the current batch.             | LG   |
| [Snap Paste](snap-paste.md)                   | Planned     | Paste a screenshot, URL or text into the existing file review flow.                 | SP   |
| [Strip metadata](strip-metadata.md)           | Planned     | Remove tested image metadata locally before uploading or encrypting.                | SM   |
| [Sender recovery](sender-recovery.md)         | Planned     | Recover private sender status with a one-time code.                                 | RCV  |
| [Transfer receipts](transfer-receipts.md)     | Planned     | Show useful per-file delivery status without claiming an unverified browser save.   | TR   |
| [Burn after download](burn-after-download.md) | Planned     | Offer burn only for supported transfers with a confirmable destination.             | BA   |
| [Snap Copy Live](snap-copy-live.md)           | Planned     | Pair two visible browser sessions and send several reviewed batches.                | PL   |
| [Snap Request](snap-request.md)               | Planned     | Create an upload-only collection and an accessible guest submission page.           | SR   |

## Verification

Test Angular signals, templates and browser behaviour, then run `npm run check`. Verify keyboard focus, narrow screens and both sharing modes.

Follow the [project instructions](../AGENTS.md). Update privacy text and release notes when behaviour changes. Keep planned work out of store announcements.
