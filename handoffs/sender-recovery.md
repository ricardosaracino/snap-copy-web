# Sender recovery for Web

[Project handoffs](README.md) · [Shared feature brief](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/handoffs/sender-recovery.md) · [HTTP contract](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md)

## Goal

A transfer UUID identifies the session. A random six-digit code restores read-only status for up to ten minutes, capped by transfer expiry. Rotate it on use without extending its lifetime. Five bad guesses disable recovery only. Never expose the code in a URL, QR, log or persistent client storage.

Secure Copy still requires the original key for local decryption. A code cannot restore write access, queued files, previews or keys. Keep the current writer independent of the status grant.

## Next steps

Start in `src/app/upload/sender-signal.ts` and the router. After creation show the UUID and code separately. Replace the address with `/upload/:uuid` or `/secure/upload/:uuid`. Keep the public landing pages indexable and private routes out of canonical URLs and the sitemap. On reload prompt for the code, then the original Secure key. Retry a wrong key locally. Use browser memory only, without a shared worker. Test reload, cancellation, hard refresh and an empty final list.

## Verification

Planned. The current baseline has no sender recovery flow. Run [RCV](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#scenarios) against both Standard and Secure Copy before rollout.
