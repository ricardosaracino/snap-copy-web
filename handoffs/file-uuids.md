# File UUIDs for Snap Copy Web

[Web handoffs](README.md) · [File contract](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md#file-uuids) · [API storage](https://github.com/ricardosaracino/snap-copy-api/blob/main/handoffs/sqlite-wal.md#file-uuids) · [Migration tests](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/TESTING.md#sqlite-wal-recovery)

**Implemented in Web 2.1.2 for Standard, Secure and Reverse Copy.**

## Contract

| Value               | Purpose                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| Transfer UUID       | Existing public link, QR, receive session, manifest and transfer-wide operations               |
| File `uuid`         | Server-issued UUID for one publication, returned in upload responses and listings              |
| Standard `filename` | Display and save name, subject to existing safe-name checks                                    |
| Secure `filename`   | Encrypted name for local name decryption and the existing file and preview encryption contexts |

The API assigns a new file UUID for each successful publication. Web normalizes UUIDs to
lowercase and rejects missing or malformed identifiers and duplicate UUIDs in a listing.
See [api.models.ts](../src/app/api/api.models.ts) and the [HTTP client](../src/app/api/transfer-api.ts).

| Operation                      | Path relative to the mode's API base URL       |
| ------------------------------ | ---------------------------------------------- |
| Publish a file                 | `POST /upload/:transferUuid`                   |
| Read the listing               | `GET /download/:transferUuid`                  |
| Fetch the original             | `GET /download/:transferUuid/:fileUuid`        |
| Fetch a thumbnail              | `GET /thumbnail/:transferUuid/:fileUuid`       |
| Fetch a large Standard preview | `GET /thumbnail/large/:transferUuid/:fileUuid` |
| Delete one file                | `DELETE /upload/:transferUuid/:fileUuid`       |

Secure Copy adds `/secure` to the configured base URL. The upload and delete requests require
the sender's write token. File reads use the two UUIDs. A failed lookup stays in the same
mode and never falls back to a filename.

## Uploads and replacements

The [sender](../src/app/upload/sender-signal.ts) keeps the original multipart name and any
encrypted payload across retries. It checks that the API returns the submitted encrypted
name. The [upload queue](../src/app/upload/upload-signal.ts) keeps the local file until
publication and associates the returned UUID with that upload.

When the API replaces a stored name, the upload page drops the previous row and releases
its preview. **Delete all** removes completed uploads individually by UUID and leaves the
transfer open. A delayed deletion for an older upload cannot delete its replacement.

## Refreshes and Secure Copy

The [download list](../src/app/download/download.html) tracks each row by file UUID.
[Reverse Copy](../src/app/download/receive-signal.ts) waits for the current batch to finish
before applying a refresh. The [download signal](../src/app/download/download-signal.ts)
keeps unchanged rows in server order. A different UUID resets the preview, selection and save
status even when the filename, size and expiration match. A changed list also closes any
open repeat-download confirmation.

The [Secure Copy session](../src/app/secure/secure-session-signal.ts) passes the encrypted
name to the [worker](../src/app/secure/secure.worker.ts) even after the display name is
available. The [v2 format](../README.md#secure-share-v2-format) still uses the encrypted
name to authenticate the file and its preview. The manifest format stays the same.

## Rollout and acceptance

Configure `API_BASE_URL` for the [compatible API version](https://github.com/ricardosaracino/snap-copy-proposal/blob/main/HTTP.md#client-transition).
Verify that uploads and listings return the same UUID for a file and that replacing it
issues a new UUID. Older clients need a compatible route during the transition.

Run `npm run check` for the Web checks. The following suites cover the migration.

- [API requests](../src/app/api/transfer-api.spec.ts) and [uploads](../src/app/upload/upload-signal.spec.ts)
  cover URL construction, authorization, UUID validation, retries, expiry and stale deletions.
- [Downloads](../src/app/download/download-signal.spec.ts) and [receiving](../src/app/download/receive-signal.spec.ts)
  cover replacements, preview cleanup, reconnects and updates during a save.
- [Secure fixtures](../src/app/secure/secure-crypto.spec.ts) cover the existing encrypted
  names, files and previews with independent file UUIDs.

Before rollout, check Web uploads on Android and Windows, Windows uploads on Web and
phone-to-PC Reverse Copy in both modes with the matching API.
