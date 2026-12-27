# Snap Request for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/snap-request.md) · [HTTP contract](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md)

Create an upload-only collection and an accessible guest submission page.

Requires isolated owner and contributor grants, independent storage limits and owner events.

Related handoffs — [Shared WebSockets](websockets.md)

## Integration points

Use separate owner and contributor routes with shared file selection, validation and progress controls. Keep the ordinary download and share dialog out of the guest route.

## Implementation

1. Owner chooses limits, expiry and accepted formats. Generate a contribution link with no owner grant. Explain access loss on closing the private owner view. Display accepted files by batch, review, download, remove or close.
2. Guests review only their own pending files and outcomes. Use the request-specific API for every operation. Never build a regular download link. Preserve owner refresh when the socket fails.

## Acceptance

Use two isolated guest profiles. Check identical names, a closed request, loss of owner credentials, refused types, exhausted capacity and no owner state in guest HTML or network responses.

**Cross-client check [SR](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Two contributors submit the same filename. Verify neither sees the other, the owner receives both and closing intake prevents further publication.
