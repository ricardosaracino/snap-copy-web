# File UUIDs for Snap Copy Web

[Web handoffs](README.md) · [File contract](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md#file-uuids) · [API storage](https://github.com/ricardosaracino/snap-copy-api/blob/main/handoffs/sqlite-wal.md#file-uuids) · [Migration tests](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#sqlite-wal-recovery)

**Proposed migration for Standard, Secure and Reverse Copy.** Keep the existing Angular
components and shared transfer services. The API assigns one UUID to each published file.
Use it for requests and gallery identity. Keep the original or encrypted filename separate.
The Web app needs no SQLite dependency.

## Contract

| Value               | Purpose                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| Transfer UUID       | Existing public link, QR, receive session, manifest and transfer-wide operations               |
| File `uuid`         | Server-issued UUID for one publication, returned in upload responses and listings              |
| Standard `filename` | Display and save name, subject to existing safe-name checks                                    |
| Secure `filename`   | Encrypted name for local name decryption and the existing file and preview encryption contexts |

In [api.models.ts](../src/app/api/api.models.ts) replace `FileResponse.slug` with `uuid` for
the new contract. Share UUID validation across upload responses and listings. Reject missing,
malformed or repeated file UUIDs in a listing. Preserve the existing size, expiry and preview
validation. Use `transferUuid` and `fileUuid` for arguments where both appear.

In [transfer-api.ts](../src/app/api/transfer-api.ts) keep the shared methods for both modes.
Build original, preview and single-file delete requests with the transfer and file UUIDs.
Use the corresponding `/secure` routes for Secure Copy. Keep the existing authorization rules.
Never derive a URL from `filename` or substitute a file UUID into a transfer link.

## Send and delete

1. In [sender-signal.ts](../src/app/upload/sender-signal.ts) preserve the exact multipart
   name and staged Secure payload through retries. The file UUID is unknown until the API
   replies. Compare the returned Secure `filename` with the submitted encrypted name.
2. In [upload-signal.ts](../src/app/upload/upload-signal.ts) keep local queue identity until
   publication. Validate and store the server UUID on success. Use that UUID for individual
   removal and file requests made by **Delete all**. Keep whole-transfer deletion separate.
3. If publication replaces the same stored name, only the current UUID remains available.
   A delayed delete or stale response must never remove a replacement. Preserve existing
   cancellation, retry and manifest publication behaviour.

## Receive and decrypt

- In [download-signal.ts](../src/app/download/download-signal.ts) key rows, progress, selection,
  preview lookups and save results by file UUID within the transfer. Update the
  [template tracking key](../src/app/download/download.html) and reconcile manual and
  [Reverse Copy refreshes](../src/app/download/receive-signal.ts) consistently.
- Preserve unchanged rows. A new UUID means a new file even when the name, size and expiry
  are identical. Revoke obsolete object URLs and ignore stale preview or download completions.
  Keep new arrivals outside an active batch.
- In [secure-types.ts](../src/app/secure/secure-types.ts) distinguish the encrypted filename
  from the request identifier. Update [secure-session-signal.ts](../src/app/secure/secure-session-signal.ts)
  and [secure.worker.ts](../src/app/secure/secure.worker.ts) to pass encrypted names to the
  worker. Keep the encrypted value available after producing the display name.
- In [secure-crypto.ts](../src/app/secure/secure-crypto.ts) preserve the existing bytes used
  to authenticate the name, original and preview. The encrypted name remains part of the v2
  cryptographic context. Do not replace it with a UUID or change the transfer manifest.

## Rollout and acceptance

Use the [versioned client transition](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md#client-transition).
Keep legacy handling isolated while the current API is active. Select the contract explicitly.
A failed UUID lookup cannot fall back to a name-based request or a different sharing mode.

- Update the [API tests](../src/app/api/transfer-api.spec.ts) and [upload tests](../src/app/upload/upload-signal.spec.ts)
  for distinct transfer and file UUIDs, malformed IDs, duplicate rows, retry, expiry,
  authorization and stale deletion. Assert exact paths and unchanged multipart names.
- Exercise [download](../src/app/download/download-signal.spec.ts) and
  [receive](../src/app/download/receive-signal.spec.ts) refreshes during a save, including
  equal-size replacement, old preview responses and reconnects.
- Use the existing [Secure fixtures](../src/app/secure/secure-crypto.spec.ts) to verify that
  unchanged encrypted names, originals and previews work with unrelated UUIDs. Reject
  mismatched encrypted names and wrong keys.
- Run `npm run check` when implementing. Verify Web uploads on Android and Windows, Windows
  uploads on Web and phone-to-PC Reverse Copy in both modes before rollout.
