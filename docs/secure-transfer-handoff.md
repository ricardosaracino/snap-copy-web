# Secure Transfer handoff for Snap Copy Web

**Status — planned work.** The 1.2.0 version change and this handoff do not enable encrypted transfers. Coordinate with `snap-copy-api/docs/secure-transfer-handoff.md` before enabling the menu item. Scope covers the browser and API only.

## Reuse both pages

Add **Secure Transfer** to the existing **More options** menu in [app.html](../src/app/app.html). Offer a way back to standard upload. Start a fresh transfer when switching modes. Keep existing uploads in their original mode.

Configure [app.routes.ts](../src/app/app.routes.ts) with one `TRANSFER_API` token. Reuse the current lazy component loaders and keep secure pages client-rendered. Mark secure pages `noindex, nofollow`.

- `/` and `/download/:uuid` use `{ provide: TRANSFER_API, useExisting: Api }`.
- `/secure` and `/secure/download/:uuid` use `{ provide: TRANSFER_API, useClass: SecureApi }`.
- Both upload routes render `Upload`. Both download routes render `Download`. Keep support email on `Api`.

Type the token with the shared transfer methods from [Api](../src/app/api/api.ts). Keep the two concrete providers and the existing signal factories. Use a stateless encryption helper for library calls. Avoid a separate hierarchy of components, services or interfaces for each operation.

## Keep API calls in the signals

1. Replace `inject(Api)` in [uploadSignal](../src/app/upload/upload-signal.ts) and [downloadSignal](../src/app/download/download-signal.ts) with `inject(TRANSFER_API)`. Move the expiry lookup from [Upload](../src/app/upload/upload.ts) into the upload signal. This removes the direct standard API call that would otherwise bypass the secure provider.
2. Expose read-only `locked`, `unlocking` and error state. Keep the `if (api instanceof SecureApi)` check inside the signals. Components render the prompt and pass the input to a signal method. Clear the input immediately on submission. Keep the passphrase out of reactive state, logs, storage, URLs and telemetry.
3. On secure upload, ask for a passphrase and confirmation before accepting a drop or selection. Offer a generated six-word passphrase and warn that recovery is unavailable. Use `upload.initialize(passphrase)` once, then reuse `upload(files)`, progress, retry and deletion. Standard upload remains ready on entry.
4. Move the immediate download listing into `load(passphrase?: string)`. Call `load()` automatically only for standard links. For a secure link, `downloads.load(passphrase)` fetches the encrypted manifest, unlocks it locally and populates the existing gallery only after authentication succeeds. Missing input keeps the page locked. A failed unlock allows another attempt with no filenames or previews exposed.
5. Keep the transfer key and sender credential in memory, scoped to the active UUID. Cancel requests, invalidate pending unlocks, revoke object URLs and clear keys and decrypted state on lock, expiry, UUID change or destruction. Observe route parameter changes in place. A late response from an old transfer must never unlock a new one. Refresh requires the passphrase again.

## Send and receive

Use the configured API base, normally `/api`. The following paths are relative to that base.

- Create a transfer with `POST /secure` and the existing randomly generated UUID. Retain the returned `expiresAt` and sender-only `writeToken`. Send the token as a bearer credential only for mutations.
- Encrypt each original and locally generated preview separately. Use fresh random object IDs and binary bodies for `PUT /secure/upload/:uuid/:fileId`. Never send an original multipart filename or MIME type. Skip unsupported previews and keep the file downloadable.
- Publish the encrypted file list using `PUT /secure/manifest/:uuid` after the required uploads succeed. Use the API's conditional writes. Enable sharing only after publication. For deletion, publish the revised manifest before removing the referenced objects. Keep retries idempotent.
- Update [ShareDialog](../src/app/upload/share-dialog/share-dialog.ts) to build both the link and QR from the same path, `/secure/download/:uuid`. Share the passphrase separately. Keep the standard URL unchanged.
- Read `GET /secure/manifest/:uuid` and `GET /secure/download/:uuid/:fileId` as bytes. Resolve previews asynchronously into local object URLs. Adapt the existing synchronous thumbnail mapping so encrypted URLs never go directly into image elements. Preserve the original names and file order from the authenticated manifest.

## Encryption and compatibility

Generate a random 256-bit transfer key in the browser. Use [Argon2id](https://doc.libsodium.org/password_hashing/default_phf) with a fresh salt to derive a wrapping key. Authenticated encryption protects the transfer key and manifest. The public manifest header contains only decoding parameters, including the format version, salt, bounded KDF settings, nonces and wrapped key. Encrypt names, types, original sizes, order and object references.

Use [libsodium secretstream](https://doc.libsodium.org/secret-key_cryptography/secretstream) for file and preview bytes. Bind ciphertext to the UUID, object ID and purpose. Require the authenticated final record before marking a download complete. Reject corrupt or truncated data. Never fall back to plaintext.

Before implementation, agree on a versioned binary format, passphrase encoding, KDF limits, framing and test fixtures. Keep protocol versioning independent of npm versions. Benchmark on mobile browsers and verify the worker and library under the production CSP. Keep third-party scripts off secure pages.

## Acceptance checks

- Test both providers with the same pages. Verify standard transfers, progress, retry, delete, expiry lookup, support email and QR links still work.
- Round-trip empty files, Unicode filenames, duplicate selections, missing previews and a 100,000,000-byte file. Inspect actual request headers, bodies and QR text for plaintext or secrets.
- Cover wrong passphrases, rapid resubmission, altered manifests, interrupted writes, expired links, navigation between UUIDs and an unlock that completes after leaving the page.
- Run the project tests, lint, configuration checks and production build. Verify a complete secure upload and download against the matching API before advertising the feature.
