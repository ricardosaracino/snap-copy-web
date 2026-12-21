# Snap Copy Web

**[Open Snap Copy](https://snapcopy.cc/)** · [Setup](#getting-started) ·
[Checks](#commands-and-checks) · [Architecture](#architecture) · [File transfers](#application-behavior) ·
[API configuration](#api-configuration) · [Deployment](#build-and-deployment) · [Changelog](CHANGES.md) ·
[Privacy Policy](#privacy-policy) · [License](#license)

Share files between devices with a link or QR code. You don't need an account.

| Mode                                | Start a transfer                                              | What recipients need                                        |
|-------------------------------------|---------------------------------------------------------------|-------------------------------------------------------------|
| [Standard Share](#upload-and-share) | Choose or drop files on the homepage.                         | The link or QR code gives anyone access to available files. |
| [Secure Share](#secure-share)       | Select **Secure Copy**, set a key, then choose or drop files. | The link or QR code and the key, sent separately.           |

Once the app confirms a file is available, select **Standard Share** or **Secure Share** to get
the link and QR code. Keep the upload page open to add or remove files. Refreshing the page,
selecting the logo or switching modes starts a new transfer. Files you leave behind stay
available through the original link until they expire.

`snap-copy-web` is the Angular 22 frontend for Snap Copy. It uses TypeScript 6, RxJS, Tailwind CSS 4,
SCSS, and Optimus UI. The [Snap Copy API](https://github.com/ricardosaracino/snap-copy-api)
handles storage, Standard Share previews, support email and cleanup. Each file expires
independently, one hour after its upload finishes on `snapcopy.cc`.

The footer links to the [Android APK](https://github.com/ricardosaracino/snapcopy-android/raw/refs/heads/main/releases/latest/download/snapcopy.apk),
[Snap Copy for Windows](https://apps.microsoft.com/detail/9n5r51nhg5rn?hl=en-US&gl=CA), and
[Snap Scrape for Chrome](https://chromewebstore.google.com/detail/snap-scrape/phjhhaebghiidafogammhkgmnodakgfa).

## Getting started

Check your local tool versions with `node --version` and `npm --version`.

- Use a Node.js version that matches `^22.22.3 || ^24.15.0 || >=26.0.0`.
- Use npm 11.16.0, as specified by `packageManager` in [package.json](package.json).
- To upload, download, or send support messages locally, run the
  [matching API](https://github.com/ricardosaracino/snap-copy-api#local-development) at
  `http://localhost:3000`. Sending support messages requires working mail credentials on the API.
  Builds and automated tests can run without a live API.

Install the locked dependencies and start the frontend from the repository root.

```bash
npm ci
npm start
```

Open `http://localhost:4200/`. The development server reloads when you change source files and
proxies `/api/v2/**` to the local API. You don't need a local environment file for the default API
address. To use a different one, copy [.env.example](.env.example) to `.env` and follow
[API configuration](#api-configuration).

Check that your terminal and IDE use a supported Node version. In Windows PowerShell, use
`npm.cmd` or `npx.cmd` if the execution policy blocks their PowerShell launchers.

### Dependency install scripts

The repository's `allowScripts` policy approves `@parcel/watcher`, `esbuild`, `lmdb`, and
`msgpackr-extract` by package name, including future versions. npm 11.16.0 warns about unreviewed
install scripts but still runs them by default. The following command lists packages that
need review without changing the policy.

```bash
npm approve-scripts --allow-scripts-pending
```

After you've reviewed a new package's scripts, approve it by name with
`npm approve-scripts --no-allow-scripts-pin package-name`, then commit the updated `package.json`.
See the [npm approval documentation](https://docs.npmjs.com/cli/v11/commands/npm-approve-scripts/).

## Commands and checks

These commands use the tools installed in the project.

| Task                                             | Command                     |
|--------------------------------------------------|-----------------------------|
| Development server                               | `npm start`                 |
| Release checks and production build              | `npm run check`             |
| Production build, including postbuild processing | `npm run build`             |
| Watch a development build                        | `npm run watch`             |
| Unit tests once                                  | `npm test -- --watch=false` |
| Unit tests in watch mode                         | `npm test`                  |
| Build, formatting, and configuration tests       | `npm run test:config`       |
| All lint checks                                  | `npm run lint`              |
| TypeScript, template, and script lint            | `npm run lint:app`          |
| CSS and SCSS lint                                | `npm run lint:styles`       |
| Apply supported lint fixes                       | `npm run lint:fix`          |
| Format the project                               | `npm run format`            |
| Check project formatting                         | `npm run format:check`      |

Before submitting an application change, run the release checks from the repository root.

```bash
npm run check
```

This checks formatting, runs both linters, runs configuration and unit tests, then builds the
production site and validates its CSP placeholders. It stops at the first failure. The table
lists the individual commands for rerunning a failed step.

`npm start`, `npm run build`, and `npm run watch` embed their startup time in the application.
About displays it beneath the version in UTC as `Built yyyyMMddHHmm`, for example,
`Built 202612091430`. The timestamp stays fixed when you reopen About or reload the page.
Development serve/watch rebuilds retain the same timestamp until the process is restarted.
Direct Angular CLI commands and unit tests omit the timestamp by default.

App tests run through the Angular CLI unit-test builder with Vitest and jsdom. The `.spec.ts`
files sit alongside the components and state helpers they test. `test:config` uses Node's test
runner to check the build launcher, CSP validation, crawler metadata, formatting, and lint rules.
End-to-end testing isn't set up.

To format just the file you're working on, use
`npm exec --no -- prettier --write "path/to/changed-file"`. ESLint checks TypeScript, scripts,
templates, accessibility, and Tailwind classes. Stylelint checks CSS and SCSS. Prettier preserves
the spacing in tests and HTML templates. The project formatting rules live in
[.editorconfig](.editorconfig), [.prettierrc](.prettierrc), and [.prettierignore](.prettierignore).
[.gitattributes](.gitattributes) keeps text files on LF line endings across platforms.
You'll find the repository conventions and required checks in [AGENTS.md](AGENTS.md).

To generate a component with the local CLI, run
`npm run ng -- generate component component-name`.

## Architecture

The upload and download components handle the file picker, dialogs and other browser interactions.
The [upload](src/app/upload/upload-signal.ts) and [download](src/app/download/download-signal.ts)
signals manage queues, retries, cancellation and which actions are available. Both use the
[`TransferApi`](src/app/api/transfer-api.ts) HTTP contract. The dashed arrows show when the
signals use a Secure Share session.

```mermaid
flowchart TD
  Upload --> send[uploadSignal]
  Download --> receive[downloadSignal]
  SupportDialog --> mail[emailSignal]
  send --> sender[senderSignal]
  sender -.-> session[secureSessionSignal]
  receive -.-> session
  session --> worker["Secure Share worker"]
  sender --> transfer[TransferApi]
  receive --> transfer
  transfer -->|Default| standard[StandardApi]
  transfer -->|Secure routes| secure[SecureApi]
  mail --> email[EmailApi]
  standard -->|/api/v2| backend[Snap Copy API]
  secure -->|/api/v2/secure| backend
  email -->|/api/v2/mail| backend
```

[App configuration](src/app/app.config.ts) provides `StandardApi` by default. The
[secure routes](src/app/app.routes.ts) provide `SecureApi` to the same components.
[`EmailApi`](src/app/api/email-api.ts) uses the same [public API base](#api-configuration) on
every route. The browser loads [public settings](#public-environment) once at startup for
file size checks and error messages. The server enforces all upload limits.

The [sender signal](src/app/upload/sender-signal.ts) keeps the write token in memory and retries
manifest publication independently of file uploads. Each
[secure session](src/app/secure/secure-session-signal.ts) owns a
[worker](src/app/secure/secure.worker.ts) for encryption, decryption and preview generation.
Locking the session terminates the worker and discards its keys.

## Application behavior

### Secure Share

1. Select **Secure Copy** (closed lock) or open `/secure` over HTTPS or localhost. On narrow
   screens, only the lock icon appears. **Standard Copy** (open lock) switches back.
2. Choose **Generate passphrase** for six random words or enter a unique key. We recommend at
   least 16 characters. The minimum is four. Use the eye icons to check each entry and save
   the key somewhere safe. Snap Copy can’t recover it.
3. Confirm the key and select **Continue**. This step stays on your device. Choose or drop
   files. The transfer clock starts when the first encrypted file is ready to upload.
4. Select **Secure Share** once the browser has saved the encryption details and confirmed at
   least one file is available. If saving those details fails, **Retry Secure Share** sends
   them again without uploading the files a second time.
5. Send the key separately from the link or QR code. Both point to `/secure/download/:uuid`.
   Recipients enter the key and select **Continue** to see the files. **Download** saves the
   checked files. **Relock files** hides the list and requires the key again.

The server receives encrypted names, files and optional previews. It can see encrypted sizes,
file counts, preview availability and request times. Encrypted originals, previews and the
manifest count toward the transfer size limit. Use a strong key because anyone who obtains
the manifest can try guesses offline.

#### Secure upload and download requests

When the first encrypted file is ready, the sender calls `PUT /api/v2/secure/transfer/:uuid`.
With the returned token, the browser sends `PUT /api/v2/secure/manifest/:uuid` and the first
`POST /api/v2/secure/upload/:uuid` in parallel. The upload queue continues while the manifest
is pending. The browser retries a failed manifest request once automatically.
Each multipart upload sends an encrypted file and optional encrypted preview with the same
encrypted filename. Retrying a file reuses the encrypted bytes and filename.
The sender deletes a file and its preview with one `DELETE /api/v2/secure/upload/:uuid/:encFilename`.

Recipients fetch `GET /api/v2/secure/manifest/:uuid` first. The browser checks for a future
`Transfer-Expires-At` deadline before sending the manifest to the worker. Once it unlocks the key,
`GET /api/v2/secure/download/:uuid` returns the same listing fields as Standard Share, with
encrypted names and stored byte counts. The worker uses [libsodium](https://github.com/jedisct1/libsodium.js) to
decrypt names, previews and downloads. See the [v2 wire format](#secure-share-v2-format)
and [compatibility tests](src/app/secure/secure-crypto.spec.ts).

Earlier binary manifests, encrypted file lists and object IDs are incompatible with this format.
Without a matching API, secure operations fail without sending plaintext. Switching to Secure
Share keeps the original document and its security policy. Review the
[deployment requirements](https://github.com/ricardosaracino/snap-copy-ops#production-layout)
and [CSP for all entry points](https://github.com/ricardosaracino/snap-copy-ops#csp-compatibility)
before releasing a new build.

#### Secure Share v2 format

Both manifest requests use `application/json`. The API stores the same fields in `manifest.json`.
The following values come from the [compatibility fixture](src/app/api/test/manifest.ts).

```json
{
  "version": 2,
  "kdf": {
    "algorithm": "Argon2id",
    "iterations": 2,
    "memoryMiB": 64
  },
  "salt": "CAgICAgICAgICAgICAgICA",
  "nonce": "CQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJ",
  "wrappedTransferKey": "BWv69VQUnOmGa3ZGn3Uff4O-tWMJ91Xdmk8rA0uPNmN-Y0E72FVupmNeh0yXWHsw"
}
```

- Generate a fresh 16-byte salt and 24-byte nonce per transfer. Encode each of these and the
  48-byte wrapped transfer key as unpadded Base64URL. Only the fields and parameters shown
  above are accepted. The manifest excludes filenames, file lists and sender credentials.
- Normalize the typed key (`userSecret`) to NFC, encode it as UTF-8 and derive a 32-byte
  wrapping key using Argon2id13 with two operations and 64 MiB. XChaCha20-Poly1305-IETF wraps
  a random 32-byte `transferKey`. The authenticated data is `snap-copy/v2/<uuid>/wrap` followed by
  ASCII `SCP2`, the two parameter bytes (`02 40` in hex), the decoded salt and the decoded nonce.
  JSON whitespace and field order do not affect authentication.
- Derive two 32-byte libsodium subkeys with context `SnapCopy`. ID 1 protects filenames and
  ID 2 protects streams. Encrypt each UTF-8 filename with XChaCha20-Poly1305-IETF and a new
  24-byte nonce. Authenticate `snap-copy/v2/<uuid>/name` followed by the same `SCP2` prefix,
  parameter bytes, decoded salt and decoded wrapping nonce, then the decoded wrapped key.
  Encode the nonce, ciphertext and tag together as unpadded Base64URL. Pass the resulting
  `encFilename` unchanged on every request for that file.
- Each original and preview uses an independent XChaCha20-Poly1305 secretstream. Authenticate
  `snap-copy/v2/<uuid>/file/<encFilename>` or `snap-copy/v2/<uuid>/preview/<encFilename>`
  on every record. The 24-byte header precedes 1 MiB plaintext chunks with 17 bytes of
  overhead per chunk. Use `TAG_MESSAGE` until the last record, which uses `TAG_FINAL`.
  Empty files use one empty final record. Check framing and tags before releasing the bytes.
- The browser creates optional WebP previews up to 640 pixels on the longest side and 1 MiB
  before encryption. The API stores the preview with the same token under `.thumbs`.
  Each transfer has an `access.json` with the sender token digest and expiry. The API lists
  encrypted files directly from the group directory, excluding the access record and manifest.

### File and transfer expiration

In Standard Share and Secure Share, each file is available for up to one hour after its upload
finishes. For example, if you upload a file at 2:00 PM and another at 2:45 PM, the first expires
at 3:00 PM and the second at 3:45 PM. The sender can remove either file earlier.

Both pages display the API's `expiresAt` in local time. After each successful upload, the
browser checks the listing. Uploads that finish during a check share one follow-up request.
Only files with a confirmed future deadline can enable the Share button and QR code.

- **Unable to verify** means both attempts to fetch the listing failed and this file has
  no previously confirmed deadline. Select **Retry expiration check** to check again without
  resending files. Previously confirmed times remain in effect.
- **Expired** means the deadline has passed or the listing returned a missing or invalid
  expiration time. The row stays visible, its preview disappears and downloads and retries
  skip it. Secure Share also cancels pending preview requests and releases decrypted preview
  URLs for that file. A fresh listing omits files the API no longer serves.

Only successful sender operations can extend transfer access. A completed upload, a saved
Secure Share manifest or a successful file deletion can move the deadline. A rejected upload,
a failed deletion or a recipient download leaves the deadline unchanged. An upload must finish
while the transfer is still active. When access ends, the upload page starts fresh. Secure Share
clears its keys and returns to the key prompt. Refresh the download page to see files added later.

### Upload and share

- Choose or drop files. Uploads start automatically and run one
  file at a time. New selections appear at the top of the list and join the end of the queue.
  Within a selection, files keep the order supplied by the picker or drop. A mixed drop uploads
  individual files and skips folders. Zip a folder to send it as one file.
- The app keeps the first file for each exact filename, including files with temporary failures.
  To replace a file with another of the same name, remove it first.
- When public settings are available, the browser skips files that exceed the original file
  size limit or cannot fit in a transfer on their own. Secure Share accounts for encryption
  overhead before starting encryption. Other files continue uploading in order.
- The API checks file size, filename length, file count, transfer size and available storage.
  Both modes show the filename and reason for a rejection or failure above the file list.
- **Standard Share** becomes available once the API confirms at least one file is available.
  It shows an SVG QR code and a download link for the current group.
- Removing a completed upload keeps its row and preview visible with a spinner until the API
  confirms removal. An already missing file counts as removed. Other errors leave the file in
  place so you can try again. You can't remove files while an upload or deletion is in progress.
- Leaving or refreshing the upload page clears the sender token, even when the browser caches
  the page for back navigation. Closing the page doesn't delete files from the server.

#### Rejected and failed uploads

| Result       | What happened                                                                                                                                | What to do                                                                                                                   |
|--------------|----------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------|
| **Rejected** | The file failed a local size check or the server returned HTTP 400, 413, 415 or 422. The file stays out of the list, totals and retry queue. | Check the message and choose a corrected file. You can reuse its name immediately. The message clears on the next selection. |
| **Failure**  | The upload failed twice, including cases where the browser received no response. The file stays in the list.                                 | Follow the message. **Retry** queues failed files in their original order after pending uploads.                             |

HTTP 413 can indicate a file size, file count, transfer size or storage limit. A browser may
finish sending the file before receiving that response. [Upload feedback](src/app/upload/upload-error.ts)
uses a recognized error code matching the HTTP status to explain the cause. Missing settings,
unknown codes and proxy errors use the existing status messages. The HTTP status alone controls
retries for requests sent to the API.

[uploadSignal](src/app/upload/upload-signal.ts) manages the queue. The
[upload page](src/app/upload/upload.ts) keeps row order stable across retries and releases
temporary image URLs when previews change, files are removed, or you leave the page.

### Download

The download page loads the group's file list once. It shows filenames, sizes, and available
thumbnails in the order the API returns them. Reload the page to see later uploads. An empty
list can mean the files expired or were removed. In either mode, select **Try again** if the
file list fails to load. After Secure Share accepts the key, you can retry the listing without
entering the key again until you relock the files or the transfer ends.

- Each available file starts checked. Use the circular checkbox beside its download button to exclude it.
  Unchecked files show **Ignored** and are skipped by individual downloads, batches, and retries.
  Check the file again to include it. Selection is disabled while transfers are in progress.
- You can download checked files individually or as a batch. When a batch starts, it takes a snapshot
  of the checked files from top to bottom, then downloads one file at a time with a 250 ms pause
  between files.
- Each file gets one automatic retry. If both attempts fail, its row moves to the top and the
  batch carries on with the remaining files. **Retry** shows the number of checked files that
  failed and starts a batch with just those files.
- The status above the list counts completed downloads among the checked files, including
  earlier downloads on this page. Ignored files are excluded from progress and download counts.
  Download controls are disabled while transfers are in progress, or when no files are checked.
- The first batch starts immediately. For later batches, **Download** asks you to confirm the
  number of checked files. A file counts as downloaded when the browser receives the save request.
  If only one file appears, check the browser's permission for multiple downloads.
- During bulk downloads, the app tries to keep the device awake using Wake Lock when available,
  or a video fallback otherwise. This isn't guaranteed to work, but downloads continue if the
  request is refused. The app releases sleep prevention when the batch ends or the page is destroyed.

[downloadSignal](src/app/download/download-signal.ts) passes completed files to the
[browser download helper](src/app/download/browser-download.ts). Standard Share uses the
attachment name from `Content-Disposition` when available and falls back to the listed name.
Secure Share uses the locally decrypted name. A file icon takes the place of a missing or
unreadable preview.

### Transfer progress

Uploads and downloads use the same
[blended progress calculation](src/app/transfer/transfer-progress.ts).
The bar gives **50% of its weight to file size and 50% to file count** for the current run.
Both parts advance as bytes transfer. A file that's halfway through contributes half its size
and half a file. Empty files count as one byte for the size calculation.

For example, suppose a 90 MB file goes first, followed by ten 1 MB files. Halfway through the
large file, the bar shows 25%. When it finishes, 90% of the bytes and 1 of 11 files have
transferred, so the bar shows 50%.

| Files transferred | Size progress | File count progress | Blended progress |
|-------------------|--------------:|--------------------:|-----------------:|
| Half of file 1    |           45% |                4.5% |              25% |
| 1 of 11           |           90% |                9.1% |              50% |
| 3 of 11           |           92% |               27.3% |              60% |
| 6 of 11           |           95% |               54.5% |              75% |
| 11 of 11          |          100% |                100% |             100% |

The app averages the two percentages before rounding to the nearest whole percent. Progress
stays at or below 99% until every transfer succeeds. Retrying a file resets only its contribution.
Adding files during a run can lower the percentage because the totals grow. Ignored downloads
are excluded from both totals.

The app recalculates queue totals when files enter or leave the queue or change status.
The [shared progress bar](src/app/transfer/transfer-progress-bar/transfer-progress-bar.ts) reads
progress directly so byte updates can refresh the bar independently of the file list.

### Support

The Support dialog checks your email address and subject and requires a message that isn't blank.
While it's sending, you can't edit or close the dialog, which prevents duplicate submissions.
If sending fails, your entries stay in the form so you can try again. The dialog closes after
a successful send and resets the form whenever it closes.

[emailSignal](src/app/email/email-signal.ts) tracks sending state and doesn't retry automatically.

### Release notes and privacy policy

The header menu also opens About, Release Notes, and Privacy Policy. Record pending changes in
[CHANGES.md](CHANGES.md). When preparing a release, check the version in
[package.json](package.json) and move the relevant entries under `## [VERSION] - Draft`.
Keep the draft label until publication.

Angular bundles [CHANGES_STORE.md](CHANGES_STORE.md) for the Release Notes dialog. List releases
newest first, with a `## Release VERSION` heading, a blank line and one short bullet per line.
Include only changes users will notice. The dialog displays plain text.

The privacy policy is also available as a standalone page at
[`/privacy-policy`](https://snapcopy.cc/privacy-policy). Edit [PRIVACY.md](PRIVACY.md) to update both
views. The prerendered page includes the full policy. The browser loads the shared policy content
when you visit the page or open the dialog for the first time.

Use a single `#` title, a `Last updated: YYYY-MM-DD` line, `##` section headings, blank lines between
paragraphs and `<support@snapcopy.cc>` for the email link. Keep the `<!-- #id -->` comments when
renaming sections so existing links still work. New sections get an ID from their heading.

## API configuration

Both sharing modes use the same browser-visible setting. The development proxy uses the
default shown in [.env.example](.env.example). To set it explicitly, use `snap-copy-web/.env`
or your shell before starting or building the app.

```dotenv
API_BASE_URL=/api/v2
```

In 2.0.0, Standard Share uses `/api/v2`, Secure Share uses `/api/v2/secure` and support requests go to
`/api/v2/mail`. When upgrading, replace any `/api` override in the build environment and rebuild
the web app with the matching Nginx configuration. The links people share still use
`/download/:uuid` and `/secure/download/:uuid`.

Configure limits and retention in the [API environment](https://github.com/ricardosaracino/snap-copy-ops#api-environment).
The UI reads each file's `expiresAt` and the transfer's `Transfer-Expires-At` header. The public
site describes a one-hour file lifetime. If you change retention, review the upload and download
instructions, About, privacy policy, page metadata and `llms.txt` for consistency.

Values set in your shell override `.env`. If neither provides a value, the app uses `/api/v2`. Setting
the value to an empty string uses the current origin's root endpoints. The client removes trailing
slashes when it builds request URLs.

`npm start`, `npm run build`, and `npm run watch` load this value through
[scripts/ng-with-env.mjs](scripts/ng-with-env.mjs) and Angular's build-time `define` option.
The value ends up in public browser JavaScript, so use it only for the API address. Rebuild or
restart after changing it. Direct Angular CLI commands and unit tests use the `/api/v2` default in
[angular.json](angular.json) and don't load `.env` automatically. Tests or app providers can
override the injectable [API_BASE_URL](src/app/api/api-base-url.ts) token.

This PowerShell example uses a same-origin reverse proxy at `/files-api` for the current shell.

```powershell
$env:API_BASE_URL = '/files-api'
npm run build
```

[proxy.conf.json](proxy.conf.json) forwards `/api/v2/**` to `http://localhost:3000` during development
and strips the `/api/v2` prefix. Restart the development server after changing the proxy.
The development proxy is excluded from the build. See
[CORS and transfer headers](https://github.com/ricardosaracino/snap-copy-ops#cors-and-transfer-headers)
in Snap Copy Ops for production proxy settings.

### Public environment

The browser requests `GET /api/v2/environment` once when the app opens, including on direct
download and Secure Copy links. [EnvironmentSettings](src/app/environment/environment-settings.ts)
keeps the result in memory across route changes. Prerendering skips the request. The app starts
immediately and sends uploads normally if settings are pending, unavailable or invalid.
Files still waiting in the queue get a size check before their turn if settings arrive later.

The [environment endpoint](https://github.com/ricardosaracino/snap-copy-api#public-environment)
returns `maxFileBytes`, `maxFilesPerTransfer`, `maxTransferBytes` and `uploadRetentionMinutes`.
Both modes compare the original file against `maxFileBytes`. Secure Share includes the encrypted
stream header and record overhead when comparing one file against `maxTransferBytes`.
The API checks live file counts, existing files, previews, manifest and storage usage.
The browser continues to use server deadlines for expiration.

### API client

[StandardApi](src/app/api/standard-api.ts) and [SecureApi](src/app/api/secure-api.ts) extend
[TransferApi](src/app/api/transfer-api.ts). The shared methods follow the
[API specification](https://github.com/ricardosaracino/snap-copy-api/blob/main/openapi.yaml).
See [api.models.ts](src/app/api/api.models.ts) for the request and response types.

| Shared method                                 | Observable result                                   |
|-----------------------------------------------|-----------------------------------------------------|
| `createTransfer(uuid)`                        | Sender grant with a write token and expiration time |
| `checkTransfer(uuid)`                         | Transfer deadline and server time                   |
| `uploadFileEvents(uuid, payload, writeToken)` | Upload progress and the final response              |
| `listFiles(uuid)`                             | Stored file metadata, including thumbnail paths     |
| `downloadFileEvents(uuid, encFilename)`       | Download progress and the final Blob response       |
| `downloadThumbnail(uuid, encFilename)`        | Thumbnail Blob                                      |
| `deleteFile(uuid, encFilename, writeToken)`   | `undefined` after file deletion                     |
| `deleteTransfer(uuid, writeToken)`            | `undefined` after transfer deletion                 |

`StandardApi.thumbnailUrl(path)` resolves either thumbnail size from the listing.
`SecureApi.getManifest(uuid)` reads the manifest and `publishManifest(uuid, manifest, writeToken)`
saves it. [EmailApi](src/app/api/email-api.ts) handles `sendSupportEmail(request)` on every route.

Requests start when you subscribe to their Observables. Use the original UUID as the transfer
identifier. At the first upload the client calls `PUT /api/v2/transfer/:uuid` for Standard Share
or `PUT /api/v2/secure/transfer/:uuid` for Secure Share.
Both modes send an empty request body and receive `{ expiresAt, writeToken }` in the body.
The [sender signal](src/app/upload/sender-signal.ts) keeps the token in memory for one transfer.
The HTTP client adds `Authorization: Bearer <writeToken>` to file uploads, manifest publication
and deletions. All reads and shared links omit the token.
For whole-transfer deletion, the API accepts the sender token at `DELETE /api/v2/transfer/:uuid`
or `DELETE /api/v2/secure/transfer/:uuid`. Removing one file in the web app uses the file route.
Pass returned `encFilename` values back unchanged. Standard listings include the display
name in `filename`. Secure listings repeat the encrypted name in both fields until the worker
decrypts it for display.

The [shared expiration timer](src/app/transfer/transfer-expiry-signal.ts) tracks `Transfer-Expires-At` on
successful transfer responses. The UI waits for a successful final response to each write,
including retries. Removing an already missing file clears its row without extending access.
The timer uses the HTTP `Date` to account for clock differences,
ignores older deadlines from late responses, and checks the time again when the tab becomes
visible. At the last known deadline the client sends a read-only `HEAD /api/v2/transfer/:uuid`
or `HEAD /api/v2/secure/transfer/:uuid` without a sender token. A `204` with a future deadline
keeps the session open. A `404` ends it. The browser also clears local state if it cannot
verify access due to an invalid response, network error or a 10-second timeout.
A missing file or preview alone never ends a transfer.

Each file in a listing has `encFilename`, `filename`, `size` in bytes, an `expiresAt` timestamp,
and nullable `thumbnailUrl` and `thumbnailLargeUrl` paths. The app rejects empty tokens and
characters outside the unpadded Base64URL alphabet in upload responses and file listings.
The page adds the configured API base URL to the start of thumbnail paths. Thumbnail URLs
stay the same when a file is replaced. The server sends `Cache-Control: no-store` so the preview
can still update.

Standard uploads send the original `File` under the multipart field `file`. Secure uploads send
an encrypted Blob under `file` and an optional encrypted `thumbnail`. Both modes support empty
originals. Let the browser set the multipart boundary. The app configures `HttpClient` with
`withXhr()` for upload progress. Sending the same stored filename to the same group replaces
that file in the API. The picker filters out duplicate display names.

Downloads keep the `Content-Disposition` and `Content-Length` headers. The calling code handles
saving the Blob. To delete a file, the client sends a DELETE request with no body. A successful
deletion returns HTTP 204. Missing files and repeated deletions return HTTP 404. Only the sender
can upload, replace or delete files.

The client checks file lists for unique tokens and valid metadata before displaying them.
HTTP errors arrive as Angular `HttpErrorResponse` values. Uploads may include an optional
machine-readable `code` in a JSON error body. Display only local messages and keep server
text, Blob contents and proxy responses out of the UI.

### Support email API

`sendSupportEmail` posts `{ from, subject, body }` to `/mail` under the same API base URL.
Send one email address, a subject, and a message as raw text. The subject and message must not be
blank. The server trims `from` and `subject`, keeps the message's whitespace, and escapes the
submitted text when composing the email.

The backend sets the sender, recipient, and email-header subject. It uses the submitted `from`
address as Reply-To and includes the submitted subject in the message body. A successful response
means Mailtrap's API accepted the message. It doesn't confirm delivery to the inbox. Invalid input
returns HTTP 400, and provider failures return HTTP 502. Keep mail provider credentials in the
backend configuration.

## Structure and styling

The app starts in [src/main.ts](src/main.ts) in the browser and uses
[src/main.server.ts](src/main.server.ts) as the server entrypoint during builds. Standalone features
live under `src/app/`, with shared providers in [app.config.ts](src/app/app.config.ts) and lazy
feature routes in [app.routes.ts](src/app/app.routes.ts). The application shell loads the
[About, Release Notes, Privacy Policy, and Support dialogs](src/app/dialogs/) on first use.
Opening them keeps the current route and transfers intact. The upload page includes its Share
dialog and the download page includes its confirmation dialog. The key prompt and passphrase word
list load only when Secure Copy asks for a key.

Tailwind CSS 4 and the Optimus Tailwind extension are loaded through
[src/tailwind.css](src/tailwind.css) and processed by the PostCSS plugin in
[.postcssrc.json](.postcssrc.json). Tailwind scans `src/app/` for utilities and excludes unit tests.
The stylesheet imports Open Sans weights 400, 500, and 600. Angular loads it before
[src/styles.scss](src/styles.scss). Use utilities for layout and appearance, and SCSS for styles
that utilities don't cover.

[theme.ts](src/app/theme.ts) uses Aura's base tokens, a fuchsia primary palette, and only the
component tokens needed by the app. When adding an Optimus control, include its Aura tokens
and those of any nested controls in the preset. The `app-dark` class on
the root HTML element controls both Optimus dark mode and Tailwind's dark variant. Global styles
provide a dark background and text colors before the theme loads. Keep the CSS layer order
`theme, base, optimus, components, utilities` the same in the Tailwind entry and the Optimus
provider. Unlayered SCSS takes precedence over layered styles.

See [AGENTS.md](AGENTS.md) for component, accessibility, state, testing, and formatting conventions.

## Rendering, SEO, and assets

The build produces static files with client hydration.
[Server routes](src/app/app.routes.server.ts) prerender `/` into `index.html` and `/privacy-policy`
into `privacy-policy/index.html`. Requests for `/secure`, `/secure/download/:uuid`,
`/download/:uuid` and other fallback routes use the
`index.csr.html` client shell. The frontend needs a static file server, and the API runs separately.

Search engines can index the homepage and privacy policy, which use `https://snapcopy.cc/` and
`https://snapcopy.cc/privacy-policy` as their canonical URLs.
Secure pages, download pages, and the client shell use `noindex, nofollow` and omit canonical
and Open Graph URLs even before JavaScript runs.
[PageSeoStrategy](src/app/page-seo.ts) updates titles, descriptions, robots metadata, and
canonical/Open Graph URLs from route data.
[public/robots.txt](public/robots.txt) allows crawling and points to
[public/sitemap.xml](public/sitemap.xml), which includes the homepage and privacy policy.

In Search Console, inspect the exact HTTPS URL in the sitemap. The HTTP and `www` homepage
addresses redirect to `https://snapcopy.cc/`. Google can report those aliases as
[Page with redirect](https://support.google.com/webmasters/answer/7440203) even when the
destination is indexed. Check the destination separately and keep the redirects in place.

[src/index.html](src/index.html) sets the default metadata, Open Graph and Twitter cards, and
WebApplication JSON-LD. All three image references point to `https://snapcopy.cc/social-preview.jpg`,
a 1200 × 630 JPEG. The Twitter card uses `summary_large_image`. If you replace the image, update the
dimensions and alt text in the metadata to match.

The `assets` list in `angular.json` copies `src/favicon.ico`, `src/icon.png`, `src/icon.svg`,
and `src/social-preview.jpg` to the output root, plus the contents of `public/`.
The header uses `icon.svg` and the footer uses `public/snap-scrape.svg`. The browser favicon uses
`favicon.ico`.
If you change the public domain, update the HTML metadata, route canonical URL, robots sitemap
URL, sitemap entries, links in `llms.txt`, and the ARD manifest's publisher domain and resource URL
together.

### Android App Links

[public/.well-known/assetlinks.json](public/.well-known/assetlinks.json) associates `snapcopy.cc`
with the Android app `cc.snapcopy.app`. It allows Android to verify the app's existing
`https://snapcopy.cc/download/` links so download QR codes can open the installed app when supported
links are enabled.

Keep the package name and SHA-256 certificate fingerprint aligned with the released Android app.
For Play-distributed builds, use the **App signing key certificate** fingerprint from Play Console.
See [Android's website association requirements](https://developer.android.com/training/app-links/configure-assetlinks).

The build copies the association to `dist/snap-copy-web/browser/.well-known/assetlinks.json`.
Keep the hidden `.well-known` directory in the browser output. See
[App Links verification](https://github.com/ricardosaracino/snap-copy-ops#public-metadata-and-android-app-links)
for the public response and device checks.

### Agentic Resource Discovery

[public/.well-known/ard.json](public/.well-known/ard.json) describes the browser-based file-sharing
website using the [ARD v0.91 specification](https://github.com/ards-project/ard-spec/blob/main/spec/ard.md).
Agents and registries can discover it at
[https://snapcopy.cc/.well-known/ard.json](https://snapcopy.cc/.well-known/ard.json) or through the
`rel="ard"` link in the HTML head. The manifest contains one `text/html` entry pointing to the
homepage, with file-sharing capabilities and representative search queries. It advertises the
website only. It doesn't publish an API contract or cryptographic trust attestations.

Keep the entry's identifier, `urn:air:snapcopy.cc:website`, stable for this website. Update its
description, capabilities, and queries when the website's behavior changes, and keep 2–5
representative queries. If the public domain changes, update both the identifier's publisher domain
and the entry's URL. Validate the document against the `ArdManifest` definition in the
[official JSON Schema](https://github.com/ards-project/ard-spec/blob/main/spec/schemas/ard-entry.schema.json).
The schema's default root validates a single entry.

The existing asset configuration copies the manifest to
`dist/snap-copy-web/browser/.well-known/ard.json`. All generated HTML entrypoints retain the
discovery link.

### LLM content guide

[public/llms.txt](public/llms.txt) publishes a concise Markdown guide at
[https://snapcopy.cc/llms.txt](https://snapcopy.cc/llms.txt), following the
[llms.txt specification](https://llmstxt.org/). It starts with `# Snap Copy` and summarizes the
sharing workflow, upload limits, temporary storage, and privacy considerations, with links to
public resources. The file supplies context for AI assistants. Crawling and indexing settings
remain in `robots.txt` and page metadata.

Keep the guide aligned with the README, privacy policy page, and About and Privacy Policy dialogs
when the service changes. Use absolute public HTTPS URLs and update them if the public domain changes.
Check its Markdown formatting with
`npm exec --no -- prettier --parser markdown --check public/llms.txt`.

The build copies the guide to `dist/snap-copy-web/browser/llms.txt`.

## Build and deployment

For the 2.0.0 upgrade, plan a coordinated switch with the matching API and Nginx configuration.
Stop new transfers and let existing transfers expire before switching formats. Check the
[compatibility requirements](https://github.com/ricardosaracino/snap-copy-ops#production-layout),
confirm the build uses `API_BASE_URL=/api/v2` and run the [project checks](#commands-and-checks).

`npm run build` writes the production static site to `dist/snap-copy-web/browser/`.
The `postbuild` step runs [validate-csp.mjs](scripts/validate-csp.mjs). It checks all three HTML
entrypoints without rewriting them or creating extra JavaScript files. Angular's small event-replay
and stylesheet-activation scripts stay inline, in their generated execution order, so rendering
doesn't wait for separate startup-script requests. JSON-LD, hydration data, prerendering, and
critical CSS stay intact.

The root element in [src/index.html](src/index.html) has
`ngCspNonce="__SNAP_COPY_CSP_NONCE__"`. Angular copies this placeholder to generated script and style
nonces. The [Nginx configuration](https://github.com/ricardosaracino/snap-copy-ops#nginx-reference-configuration)
replaces the placeholder on each HTML response with the matching CSP nonce. Serving the
placeholder unchanged under the production CSP blocks the inline scripts.

Use the [web deployment guide](https://github.com/ricardosaracino/snap-copy-ops#deploy-the-web-app)
to stage the complete browser output, including `.well-known/`, the privacy page, worker and
source maps. Verify direct links, uploads, previews, downloads, deletion and expiration in both
modes. Follow the [verification and rollback steps](https://github.com/ricardosaracino/snap-copy-ops#verify-and-roll-back)
to restore compatible web, API and proxy versions if a check fails.

Direct Angular CLI builds, `npm run watch`, and builds with npm lifecycle scripts disabled skip
validation. Use `npm run build` for releases. `npm start` works without response substitution because
the development server doesn't send the production CSP.

### Production source maps

Production builds generate source maps for the main JavaScript bundle and lazy-loaded chunks.
The JavaScript stays minified, and each bundle's `sourceMappingURL` comment links to its map.
The maps embed the original frontend source text, making it publicly readable after deployment
and available to browser debugging tools and Lighthouse. CSS source maps are disabled.
See [angular.json](angular.json) and
[Angular's source-map options](https://angular.dev/reference/configs/workspace-config#source-map-configuration).

Keep the JavaScript and map files from the same build together. Filenames change between builds,
so use the map URL referenced by the currently deployed bundle when investigating an audit.

### Security contact file

[public/.well-known/security.txt](public/.well-known/security.txt) publishes vulnerability-reporting
details at [https://snapcopy.cc/.well-known/security.txt](https://snapcopy.cc/.well-known/security.txt)
using the [RFC 9116 format](https://www.rfc-editor.org/rfc/rfc9116.html). Send reports in English to
`support@snapcopy.cc`. Angular's existing asset configuration copies the file to
`dist/snap-copy-web/browser/.well-known/security.txt` during the build.

Review the contact details and renew the file before its `Expires` timestamp. Set the new expiry
less than one year into the future, then rebuild and deploy. Update `Canonical` if the public domain
changes.

## Privacy Policy

The [Snap Copy Privacy Policy](PRIVACY.md) explains who can access shared files, how long
Snap Copy stores them, and how it handles support messages.

## License

Snap Copy Web is licensed under the [MIT License](LICENSE).

Copyright (c) 2026 Ricardo Saracino.

Third-party dependencies retain their own licenses and copyright notices. The application license
does not change the ownership or licensing of files uploaded through Snap Copy.
