# Snap Paste for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/snap-paste.md) · [Privacy](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/PRIVACY.md)

Paste a screenshot, URL or text into the existing file review flow.

Uses ordinary v2 files and the local review queue. Pairing is optional.

## Integration points

Integrate at `src/app/upload/upload.ts` and `upload-signal.ts`. Reuse file previews and the download provider. Do not intercept key entry or support form fields.

## Implementation

1. Handle deliberate paste on the active upload surface. Validate size and type, turn text into a unique UTF-8 file and screenshots into PNG. Offer review before invoking the normal upload queue.
2. Offer a bounded, escaped plain-text preview with Copy after authorized reading and any local decryption. Preserve native paste in editable elements and offer manual input if permission fails.

## Acceptance

Test HTML with script-like text, clipboard image plus text, secure key fields, cancel and browser denial. Copy must never trigger a save receipt.

**Cross-client check [SP](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios)** — Round-trip Unicode text, multiline code, a link and a screenshot. Deny clipboard access and confirm manual fallback. Cancel without a network write.
