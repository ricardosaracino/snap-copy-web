# Snap Copy Web handoffs

[Lifecycle and status definitions](../AGENTS.md#handoff-lifecycle)

Status describes this checkout. Delivery features are unreleased. Confirm deployment separately.

The shared connection covers Reverse Copy, file listings and private sender receipts. Both directions support receipts. Only sender-created transfers support recovery.

[Shared proposal](https://github.com/ricardosaracino/snap-copy-proposal) · [Roadmap](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/ROADMAP.md) · [All projects](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/README.md) · [Acceptance tests](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md)

The original proposals were based on [main at f291a33](https://github.com/ricardosaracino/snap-copy-web/tree/f291a33ce4fb40a781660c8ddfd93aff07f36fc8).
Web 2.1.0 introduced Reverse Copy and live updates for receivers. Web 2.1.2 added file UUIDs.
The 2.2.0 draft adds sender links, receipts, burn and live updates for shared downloads.
The handoffs distinguish the [current Web behavior](../README.md#application-behavior) from
proposed extensions and cross-client acceptance tests.

Keep the current Angular components, signals and shared providers wherever possible. The browser serves as the first receiver and fallback sender for phones without an app.

| Handoff                                       | Status      | Outcome                                                                                | Test |
| --------------------------------------------- | ----------- | -------------------------------------------------------------------------------------- | ---- |
| [File UUIDs](file-uuids.md)                   | Implemented | Use file UUIDs for requests, gallery rows and deletion.                                | DB   |
| [Shared WebSockets](websockets.md)            | Partial     | Share one socket, group updates and pause fallback checks in hidden tabs.              | WS   |
| [Reverse Copy](reverse-copy.md)               | Partial     | Show burn, receipts and warnings in the cards. Separate receiver approval is proposed. | RC   |
| [Live gallery](live-gallery.md)               | Partial     | Refresh shared and received files by UUID. Versioned snapshots remain proposed.        | LG   |
| [Snap Paste](snap-paste.md)                   | Planned     | Paste a screenshot, URL or text into the existing file review flow.                    | SP   |
| [Strip metadata](strip-metadata.md)           | Planned     | Remove tested image metadata locally before uploading or encrypting.                   | SM   |
| [Sender recovery](sender-recovery.md)         | Implemented | Restore uploaded files and receipts. Unlock Secure Copy previews with the key.         | RCV  |
| [Transfer receipts](transfer-receipts.md)     | Implemented | Confirm a checked original after the browser download request in either mode.          | TR   |
| [Burn after download](burn-after-download.md) | Implemented | Show Burned or Deleted for one second, including when several files leave at once.     | BA   |
| [Snap Copy Live](snap-copy-live.md)           | Planned     | Pair two visible browser sessions and send several reviewed batches.                   | PL   |
| [Snap Request](snap-request.md)               | Planned     | Create an upload-only collection and an accessible guest submission page.              | SR   |

## Verification

Test Angular signals, templates and browser behaviour, then run `npm run check`. Verify keyboard focus, narrow screens and both sharing modes.

Follow the [project instructions](../AGENTS.md). Update privacy text and release notes when behaviour changes. Keep planned work out of store announcements.
