# Snap Copy Web

Share files between devices with a link or QR code. You don't need an account.

**[Open Snap Copy](https://snapcopy.cc/)** · [Screenshots](#screenshots) · [Setup](#getting-started) · [Checks](#commands-and-checks) · [Architecture](#architecture) · [Transfers](#application-behavior) · [API configuration](#api-configuration) · [Deployment](#build-and-deployment)

[Privacy policy](PRIVACY.md) · [MIT license](LICENSE) · [Agent guide](AGENTS.md) · [Changelog](CHANGES.md)

| Mode                                | Start a transfer                                                        | What recipients need                                        |
| ----------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------- |
| [Standard Share](#upload-and-share) | Choose or drop files on the homepage.                                   | The link or QR code gives anyone access to available files. |
| [Secure Share](#secure-share)       | Select **Send with Secure Copy**, set a key, then choose or drop files. | The link or QR code and the key, sent separately.           |

Choose **Standard share** or **Secure share** to open **Share Files**. Scan the QR code or
select **Copy link**. You can also share available files while the queue is paused.
The link also covers files you add later, even after **Delete all**. To share with a new
group, select the logo to start a new transfer. Files left in the previous transfer stay
available through the original link until they expire.

To [receive files from your phone](#reverse-copy), open the transfer menu and choose
**Receive with Standard Copy** or **Receive with Secure Copy**. Scan the private QR code
on your phone to upload files. Keep the receiving page open until all files arrive.
Only give this code to someone you trust to add or delete files.

`snap-copy-web` is the Angular 22 frontend for Snap Copy. It uses TypeScript 6, RxJS, Tailwind CSS 4,
SCSS, and Optimus UI. The [Snap Copy API](https://github.com/ricardosaracino/snap-copy-api)
handles storage, Standard Share previews, support email and cleanup. Each file expires
independently, one hour after its upload finishes on `snapcopy.cc`.

The footer links to the [Android APK](https://raw.githubusercontent.com/ricardosaracino/snap-copy-android/main/releases/latest/download/snapcopy.apk),
[Snap Copy for Windows](https://apps.microsoft.com/detail/9n5r51nhg5rn?hl=en-US&gl=CA), and
[Snap Scrape for Chrome](https://chromewebstore.google.com/detail/snap-scrape/phjhhaebghiidafogammhkgmnodakgfa).

## Screenshots

Select an image to see it at full size. These desktop and mobile views show the Web 2.2.0
production build in Chromium connected to a local API through Nginx. The files are samples
and the QR codes point to the test server. For the pause and retry examples, the browser
delayed an upload and simulated a failed download.

| Choose a transfer mode                                                                                                               | Upload files                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| [![Transfer menu with four send and receive options](docs/screenshots/transfer-menu.png)](docs/screenshots/transfer-menu.png)        | [![Three files marked Uploaded and ready to share](docs/screenshots/upload.png)](docs/screenshots/upload.png)                   |
| **Share a download link**                                                                                                            | **Download selected files**                                                                                                     |
| [![Share Files with a QR code and Copy link](docs/screenshots/share.png)](docs/screenshots/share.png)                                | [![Two files marked Saved and one unchecked file marked Ignored](docs/screenshots/download.png)](docs/screenshots/download.png) |
| **Check burn before downloading**                                                                                                    | **Review transfer receipts**                                                                                                    |
| [![An orange flame marks a file for removal after download](docs/screenshots/download-burn.png)](docs/screenshots/download-burn.png) | [![Sender status shows three files transferred and one burned](docs/screenshots/receipts.png)](docs/screenshots/receipts.png)   |
| **Resume a paused upload**                                                                                                           | **Retry a failed download**                                                                                                     |
| [![Paused upload queue with Resume and Standard share](docs/screenshots/upload-paused.png)](docs/screenshots/upload-paused.png)      | [![Retry download with the failed file at the top](docs/screenshots/download-retry.png)](docs/screenshots/download-retry.png)   |
| **Receive from a phone**                                                                                                             | **Review incoming files**                                                                                                       |
| [![Receive Files with a private upload QR code](docs/screenshots/receive.png)](docs/screenshots/receive.png)                         | [![The upload deadline above three received files](docs/screenshots/received-files.png)](docs/screenshots/received-files.png)   |
| **Set a key on the sending device**                                                                                                  | **Unlock files on the receiving device**                                                                                        |
| [![Secure Copy key and confirmation fields](docs/screenshots/secure-copy.png)](docs/screenshots/secure-copy.png)                     | [![Secure Copy unlock prompt and upload deadline](docs/screenshots/secure-receive.png)](docs/screenshots/secure-receive.png)    |

See also [sending from a phone](docs/screenshots/send-mobile.png),
[saving on a phone](docs/screenshots/download-mobile.png),
[an empty download list](docs/screenshots/download-empty.png), the
[Privacy Policy dialog](docs/screenshots/privacy-dialog.png) and the
[standalone policy](docs/screenshots/privacy-policy.png).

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
| ------------------------------------------------ | --------------------------- |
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
files sit alongside the components and state helpers they test. Keep shared fixtures and mocks
in the owning feature's `test/` folder. The test TypeScript configuration includes those folders
and the application configuration excludes them. `test:config` uses Node's test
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

Only the two header popup menus share an Angular `@defer` block. The navigation buttons
render immediately. The first activation opens the requested menu once it loads. Dialogs
and key prompts render directly when needed. No transfer operation uses RxJS `defer()`.

The upload and download components handle file selection, dialogs and other browser interactions.
[ShareDialog](src/app/transfer/share-dialog/share-dialog.ts) builds a download link from the
upload page's transfer ID and sharing mode. On **Receive Files** it uses the private upload
link supplied by the receiving page. In both cases, the QR code and **Copy link** use the
same URL. File requests use a separate server-issued UUID for each upload. Replacing a file
changes its file UUID while the transfer link stays the same.

The [upload](src/app/upload/upload-signal.ts) and [download](src/app/download/download-signal.ts)
signals manage queues, retries, cancellation and which actions are available. Both use the
[`TransferApi`](src/app/api/transfer-api.ts) HTTP contract. The
[browser download provider](src/app/download/browser-download.ts) sends each file to the browser’s
download manager. Every original GET returns a claim with the file.
Web checks the response, decrypts Secure Copy files and requests the download before confirming
the claim. Both modes use the same pacing and retry rules. The dashed arrows show the paths
specific to Secure Share. The API paths assume the default [base URL](#api-configuration).

```mermaid
flowchart TD
  App --> settings[EnvironmentSettings]
  Upload -->|Select files or open sender link| send[uploadSignal]
  send -->|Check upload link and obtain receipt access| intake[ReceiveApi]
  Download --> incoming[receiveSignal]
  incoming --> intake
  intake -->|POST /api/v2/receive| backend[Snap Copy API]
  intake -->|GET or DELETE /api/v2/receive/:uuid| backend
  incoming --> events[TransferEvents]
  send -->|Private receipt updates in either direction| events
  receive -->|Download link updates| events
  events --> tickets[EventTicketApi]
  tickets -->|POST /api/v2/event-tickets| backend
  events -->|Subscribe with ticket| socket[TransferSocket]
  backend <-->|WebSocket /api/v2/events| socket
  socket -->|Scoped events| events
  Download --> receive[downloadSignal]
  incoming -->|Open or refresh received files| receive
  Upload -->|Download link from transfer UUID and mode| share[ShareDialog]
  Download -->|Private upload link| share
  send --> progress[Transfer]
  receive --> progress
  receive -->|Individual, parallel and sequential| browser[BrowserDownloadProvider]
  SupportDialog --> mail[emailSignal]
  send --> settings
  settings --> environment[EnvironmentApi]
  send --> sender[senderSignal]
  sender -.-> session[secureSessionSignal]
  receive -.-> session
  session --> worker["Secure Share worker"]
  sender -->|Create transfer, upload or delete by file UUID| transfer[TransferApi]
  sender -->|POST /transfer/:uuid/recover and PUT burn| transfer
  send -->|GET /transfer/:uuid/status| transfer
  receive -->|Confirm or release the download claim| transfer
  incoming -->|Check for transfer deletion| transfer
  receive -->|List files or download originals with claims| transfer
  send -->|Restored files| previews[filePreviews]
  receive --> previews
  previews -->|GET /thumbnail/:transferUuid/:fileUuid| transfer
  previews -.->|Decrypt previews| session
  send -->|Upload deadlines| expiry[TransferExpirySignal]
  receive -->|Listing deadlines| expiry
  expiry -->|HEAD at transfer deadline| transfer
  updates[TransferUpdates] -->|Response deadlines| expiry
  transfer -->|Default| standard[StandardApi]
  transfer -.->|Secure routes| secure[SecureApi]
  sender -.->|Publish manifest| secure
  session -.->|Read manifest| secure
  mail --> email[EmailApi]
  environment -->|GET /api/v2/environment| backend
  standard -->|/api/v2| backend
  secure -->|/api/v2/secure| backend
  email -->|/api/v2/mail| backend
```

[App configuration](src/app/app.config.ts) provides `StandardApi` by default. The
[secure routes](src/app/app.routes.ts) provide `SecureApi` to the same components.
[`EmailApi`](src/app/api/email-api.ts) uses the same [public API base](#api-configuration) on
every route. The app shell loads [public settings](#public-environment) once at startup.
The API is the source of truth for upload limits, retention and transfer availability.

The Reverse Copy routes also provide [ReceiveApi](src/app/api/receive-api.ts).
The [receive signal](src/app/download/receive-signal.ts) creates a transfer and builds
a private upload link from its UUID and write token. The phone checks the token before
enabling the upload queue. This check returns a separate receipt token. The phone uses it
for private status and receipt events. Both devices keep credentials in memory. The receiving
page already has a receive subscription, so it skips the public listing subscription.
The receiver waits for a readable transfer, including a published Secure manifest,
before opening the download gallery.

Both Receive options are available as soon as the transfer menu opens. Selecting one starts
the transfer directly with `POST /receive`. Once the transfer is created,
[TransferEvents](src/app/transfer/transfer-events.ts) requests a short-lived ticket through
[EventTicketApi](src/app/api/event-ticket-api.ts). Active subscriptions share one WebSocket.
Reconnecting renews their tickets. The receiver checks readiness over HTTP after subscribing
and on changes, with at most one check in flight. If live updates are unavailable, the visible
QR screen checks for the first upload every five seconds. The Secure Copy key prompt and file
list offer **Refresh**. Uploads, manifests and downloads continue over HTTP.
Leaving the page releases the subscription and asks the API to stop receiving.

The receive signal waits for the current listing or download batch to finish before applying
the latest update. The download signal matches files by UUID and metadata, keeps the API's
order and reuses unchanged rows. A replacement starts with a fresh selection and save status,
even if the name, size and deadline are identical. Secure Copy decrypts only new or replaced
filenames. Removing a file cancels its preview request and releases any local preview URL.

The [sender signal](src/app/upload/sender-signal.ts) keeps the write token in memory and retries
manifest publication independently of file uploads. On a sender page reload it exchanges the
private fragment for fresh credentials. The upload signal reads the sender snapshot and
restores the editable list. Both screens use [filePreviews](src/app/files/file-previews.ts)
to load available thumbnails by file UUID. Standard Copy uses the configured thumbnail URLs.
Secure Copy decrypts previews in memory after the sender or recipient unlocks the transfer.
Each [secure session](src/app/secure/secure-session-signal.ts) owns a
[worker](src/app/secure/secure.worker.ts) for encryption, decryption and preview generation.
Locking the session terminates the worker and discards its keys.

The sender reads each file's `expiresAt` from its upload response. Only the recipient requests
a file listing. The [HTTP interceptor](src/app/api/transfer-expiry.ts) sends transfer deadlines
from successful responses to `TransferUpdates`. Both pages use
[TransferExpirySignal](src/app/transfer/transfer-expiry-signal.ts) to track the individual
files and recheck transfer access with a single timer. See [expiration](#file-and-transfer-expiration)
for the distinction between file and transfer deadlines.

## Application behavior

### Sender recovery and receipts

The first upload gives you a private sender address, `/upload/:uuid#uploadToken=<token>` or
`/secure/upload/:uuid#uploadToken=<token>`. **Keep the address bar link private.** Anyone with
it can manage or delete the files. Share the QR code or use **Copy link** in the share dialog.
Both give the recipient a download address without the sender token.

Refresh to return to the [upload screen](src/app/upload/upload.ts) with the same transfer ID.
You can add files, change burn settings, share, delete files and see download receipts.
The API replaces the write, receipt and recovery tokens together. The page replaces the
fragment automatically, so you can refresh again. A previously copied address stops working.
If two tabs open the same address, only the first redemption succeeds. If the response is
lost after the server replaces the tokens, the old address cannot reopen the transfer.

Secure Copy asks for the original key to decrypt filenames and thumbnails locally and encrypt
additional files. You can retry the key without spending another token. Refreshing reloads
available thumbnails from the server. Pending uploads and encryption keys stay in memory
and are lost on refresh. The browser may retain the private address in history.
Reopening the link never extends the file or transfer deadlines. Reverse Copy uses its own
private upload link. Its sender can manage burn and see receipts until receiving ends.
Reloading that page requires scanning the active QR code again.

- **Burn all** toggles all eligible files across batches. Use the flame beside a file to change
  just that file. Burn starts off. Pause an active batch or wait for it to finish to make changes.
  The flame stays visible and disabled when you can no longer change that file’s burn setting.
  Enable burn before sharing. A later change cannot recall a copy someone already downloaded.
- The recipient sees a flame after each file status. Orange means burn is on. Grey means it is off.
  A change to one file leaves the other controls available. Live updates refresh these indicators
  in the background without showing a download progress bar.
- **Transferred** means the recipient’s app received the whole file, decrypted it if needed and
  requested a browser download or saved the file in a native app. A receipt records the file UUID, confirmation time and burn result.
  It cannot establish whether the browser finished saving the file or who opened it.
- A protected file allows one active download. The recipient sees **Burning** while the server
  confirms removal. Both lists then clear the preview and show **Burned** in red for one second
  before the row disappears. Totals remain visible.
  Keep the page open until confirmation. Closing it early can leave the file reserved until expiry.
- **Allow downloads before starting a burn transfer.** If the browser blocks a download or the
  recipient cancels a save prompt after the request, the server copy can already be gone.
  Burn cannot remove copies that recipients already have.

[TransferEvents](src/app/transfer/transfer-events.ts) uses separate tickets for public listings
and private sender receipts. [TransferSocket](src/app/transfer/transfer-socket.ts) shares one
connection per browser app. The [event protocol](src/app/transfer/transfer-event-protocol.ts)
checks the subscription kind, epoch and revision and groups changes over 200 ms. Each change
batch prompts an HTTP snapshot. If more changes arrive during a request, Web finishes it
and checks once more. File bytes and credentials stay out of change events.

Hidden tabs release their subscriptions and pause automatic checks. On return or reconnect,
each subscription requests a fresh snapshot. While disconnected, a visible page checks after
five seconds and then every 15 seconds. Connection retries keep the same polling schedule.

### Reverse Copy

1. In the [transfer menu](docs/screenshots/transfer-menu.png) on the receiving device, choose
   **Receive with Standard Copy** (`/receive`) or **Receive with Secure Copy** (`/secure/receive`).
   Keep the receiving page open until all files arrive.
2. Scan the [QR code](docs/screenshots/receive.png) with your phone, or select **Copy link**
   and open the private link on your phone. Both open `/send/:uuid#writeToken` or
   `/secure/send/:uuid#writeToken`.
   The app removes the fragment from the address bar.
   For Secure Copy, set the transfer key on your phone and give it to the receiver separately.
3. [Choose files on your phone](docs/screenshots/send-mobile.png). Uploads start immediately.
   In Secure Copy, the receiving device replaces the QR code with a
   [key prompt](docs/screenshots/secure-receive.png) once the encrypted transfer is ready.
   Enter the key and select **Continue** to see the files, or **Cancel** to clear the key
   and return home. If live updates stop, the QR screen keeps checking for files automatically.
4. Use **Burn all** or a file’s flame to remove files after a confirmed download. Watch for
   **Transferred** or **Burned** on the sending device. A browser can confirm before saving to disk.
5. While the QR code is visible, select **Cancel** to close the code and return to Standard Copy.
   If a file arrives during cancellation, it stays available for download.
6. Above the [received files](docs/screenshots/received-files.png), a separate line shows when
   the sender must finish adding files. Each file stays available until the time shown beside it.
   To get a new QR code, choose a receiving mode again from the transfer menu.

Keep the upload link and QR code private. Anyone with either can upload or delete files,
change burn, view receipts and stop receiving while the code is active. You can reuse both while active. Keep the
same phone page open for Secure Copy because a new encryption session cannot replace the
existing manifest. The API sets a fixed deadline even if the browser closes unexpectedly.

### Secure Share

1. Choose **Send with Secure Copy** in the transfer menu or open `/secure` over HTTPS or
   localhost. Choose **Send with Standard Copy** to switch back.
2. Choose **Generate passphrase** for six random words or enter a unique key. We recommend at
   least 16 characters. The minimum is four. Use the eye icons to check each entry and save
   the key somewhere safe. Snap Copy can’t recover it.
3. Confirm the key and select **Continue**. This step stays on your device. Choose or drop
   files. The transfer clock starts when the first encrypted file is ready to upload.
4. Select **Secure share** to open **Share Files** once the encryption details are saved.
   If saving those details fails, select **Retry upload** in the error message to resend them
   without uploading the files again.
5. Send the key separately from the link or QR code. Both point to `/secure/download/:uuid`.
   Recipients enter the key and select **Continue** to see the files. **Continue** stays disabled
   until the key has at least four characters. **Download** saves the checked files. **Relock**
   hides the list and requires the key again.

The server receives encrypted names, files and optional previews. It can see encrypted sizes,
file counts, preview availability and request times. Encrypted originals, previews and the
manifest count toward the transfer size limit. Use a strong key because anyone who obtains
the manifest can try guesses offline.

#### Secure upload and download requests

For ordinary shares, when the first encrypted file is ready, the sender calls `PUT /api/v2/secure/transfer/:uuid`.
With the returned token, the browser sends `PUT /api/v2/secure/manifest/:uuid` and the first
`POST /api/v2/secure/upload/:uuid` in parallel. The upload queue continues while the manifest
is pending. The browser retries a failed manifest request once automatically.
Reverse Copy uses the existing transfer and confirms manifest publication before uploading
encrypted files. This prevents a second scan from adding files with incompatible keys.
Each multipart upload sends an encrypted file and optional encrypted preview with the same
encrypted filename. Retrying a file reuses the encrypted bytes and filename.
The sender checks the returned `filename` against the submitted encrypted name and uses
`DELETE /api/v2/secure/upload/:transferUuid/:fileUuid` to remove the file and its preview.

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
  Encode the nonce, ciphertext and tag together as unpadded Base64URL. Use the result as the
  encrypted multipart filename. Preserve this value from the listing's `filename` field
  alongside the locally decrypted display name.
- Each original and preview uses an independent XChaCha20-Poly1305 secretstream. Authenticate
  `snap-copy/v2/<uuid>/file/<encryptedName>` or `snap-copy/v2/<uuid>/preview/<encryptedName>`
  on every record. The 24-byte header precedes 1 MiB plaintext chunks with 17 bytes of
  overhead per chunk. Use `TAG_MESSAGE` until the last record, which uses `TAG_FINAL`.
  Empty files use one empty final record. Check framing and tags before releasing the bytes.
- The browser creates optional WebP previews up to 640 pixels on the longest side and 1 MiB
  before encryption. The original and preview share the encrypted filename. The server assigns
  the file UUID after encryption. It plays no part in the v2 cryptographic context.

### File and transfer expiration

In Standard Share and Secure Share, each file is available for up to one hour after its upload
finishes. For example, if you upload a file at 2:00 PM and another at 2:45 PM, the first expires
at 3:00 PM and the second at 3:45 PM. The sender can remove either file earlier.

The sender shows **Uploaded** and the file's local expiration time as soon as the upload
succeeds. It reads `expiresAt` directly from the response, with no follow-up download request.
Recipients get the same deadline from the file listing. Sharing from the upload page requires
at least one file with a future deadline. Secure Share also requires a saved manifest.

When the deadline passes, the badge changes to **Expired**. A missing or invalid deadline
also makes the file unavailable. The row stays visible, its preview disappears and downloads
and retries skip it. The sender releases the local preview URL. Secure Share also cancels
pending preview requests and releases decrypted preview URLs on the recipient's device.
A fresh listing omits files the API no longer serves.

Only successful sender operations can extend transfer access. A completed upload, a saved
Secure Share manifest or a successful file deletion can move the deadline. A rejected upload,
a failed deletion or a recipient download leaves the deadline unchanged. An upload must finish
while the transfer is still active. When access ends, the upload page starts fresh. Secure Share
clears its keys and returns to the key prompt.

Reverse Copy has a separate deadline for adding files. The API sets it when the receiver
creates the QR code. Uploading more files leaves that deadline unchanged. After it passes,
you can still download each file until the expiration time in its row.

### Upload and share

- Select **Choose files** (the folder icon) to open the file picker, or drag files onto the
  upload card.
- Each drop or picker selection appears above earlier batches. Within each batch, files are
  listed and uploaded by last modified time, oldest first. Files with the same timestamp keep
  their selection order. Uploads start automatically and run one at a time. A new batch waits
  for earlier batches to finish. A mixed drop skips folders. Zip a folder to send it as one file.
- Sorting uses the original modification times locally. The API listing supplies the download
  order. A saved file gets a new modification time when it is written to the receiving device.
- The app keeps the first file for each exact filename, including files with temporary failures.
  To replace a file with another of the same name, remove it first.
- When public settings are available, the browser skips files that exceed the original file
  size limit or cannot fit in a transfer on their own. Secure Share accounts for encryption
  overhead before starting encryption. Other files continue uploading in order.
- The API checks file size, filename length, file count, transfer size and available storage.
  Both modes show the filename and reason for a rejection or failure above the file list.
- **Retry upload** appears beside **Choose files** only while failed files remain in the queue.
  It disappears when you retry or remove the last failed file.
- During uploads, **Standard share** or **Secure share** shows a spinner and is disabled.
  Select **Pause** to stop the current upload and pause the queue. You can add or remove
  files while paused. [**Resume**](docs/screenshots/upload-paused.png) restarts the interrupted
  file from the beginning and uploads the remaining files in order. Files marked **Uploaded**
  stay available to share.
- Select **Standard share** or **Secure share** to open **Share Files**. You can share available
  files even if another file failed or was rejected. In **Share Files**,
  scan the [QR code](docs/screenshots/share.png) or select **Copy link** to copy the group's
  download link. Select **Cancel**, the **×** or press **Escape** to close the dialog.
- Select the **×** beside a file to review and confirm its removal. Pending and failed files
  leave the upload list. Removing a completed upload deletes it from the server.
  The spinner stops when the API confirms removal. The preview clears immediately, and the
  disabled row shows **Deleted** in red for one second on both lists. An already missing file counts
  as removed. Other errors leave the file in place so you can try again. You can't remove
  files while an upload or deletion is in progress.
- Select **Delete all** (the circled ×) when uploads finish or are paused. Confirm once for
  the whole list, or select **Cancel** to keep every file. The app works from
  the bottom of the list up, clearing pending and failed files locally and deleting each completed
  file from the server. If a deletion fails, the app keeps that file and continues with the rest.
- Leaving the page clears the in-memory credentials and queued files. The latest private
  sender address can reopen the transfer until it expires. Closing the page leaves
  uploaded files on the server.

#### Rejected and failed uploads

| Result       | What happened                                                                                                                                | What to do                                                                                                                   |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Rejected** | The file failed a local size check or the server returned HTTP 400, 413, 415 or 422. The file stays out of the list, totals and retry queue. | Check the message and choose a corrected file. You can reuse its name immediately. The message clears on the next selection. |
| **Failure**  | The upload failed twice, including cases where the browser received no response. The file stays in the list.                                 | Follow the message. **Retry upload** queues failed files in their original order after pending uploads.                      |

HTTP 413 can indicate a file size, file count, transfer size or storage limit. A browser may
finish sending the file before receiving that response. [Upload feedback](src/app/upload/upload-error.ts)
uses a recognized error code matching the HTTP status to explain the cause. Missing settings,
unknown codes and proxy errors use the existing status messages. The HTTP status alone controls
retries for requests sent to the API.

[uploadSignal](src/app/upload/upload-signal.ts) manages the queue. The
[upload page](src/app/upload/upload.ts) keeps row order stable across retries and releases
temporary image URLs when previews change, files expire or are removed, or you leave the page.
If the API stores two uploads under the same name, only the latest upload stays in the list.
A failed deletion leaves the file and its preview available.

### Download

Opening a download link shows filenames, sizes and available thumbnails in API order.
Sender-created links follow listing changes through the shared WebSocket.
With Reverse Copy, keep the receiving page open. New files appear automatically when live
updates are available. If updates stop, select **Refresh** in the file list. Your selections and
download results stay in place for unchanged files.

The download toolbar has no Share button. To get the [QR code](docs/screenshots/share.png),
select **Standard share** or **Secure share** on the original upload page.

If [no files appear](docs/screenshots/download-empty.png), a message appears at the top of
the file list. Check the download URL. The files may have expired or been removed.
If the list fails to load, select
**Retry download** above the error. Once the server confirms the transfer has expired,
**Retry download** is disabled. After Secure Share accepts the key, you can retry the listing
without entering the key again until you relock the files or the transfer ends.

- Each available file starts checked. Use the checkbox beside its download button to exclude it.
  Unchecked files show **Ignored** and are skipped by individual downloads, batches, and retries.
  Check the file again to include it. Selection is disabled while transfers are in progress.
- Use the button beside a checked file to download it individually, even if you already saved it.
  Both batch buttons skip files marked **Saved** while any checked files remain unfinished.
  Each batch starts files in the order shown when you clicked the button.
  Secure Share finishes any active preview first and resumes previews after the batch.
- Select **Download** to download up to three files at once. Files can finish out of order.
  If only one file appears, check the browser's permission for multiple downloads.
- Select **Sequential** to save one file at a time in list order. On
  [phones](docs/screenshots/download-mobile.png), use the down arrow above three stacked lines
  to the left of **Download**. This button appears for multi-file lists.
- All downloads use the browser’s download manager. The browser decides where files go and how
  to handle duplicate names. Snap Copy never asks for folder access.
- Sequential downloads start in separate clock seconds to help preserve **Date modified** order.
  Snap Copy allows a 250 ms margin when calculating the next clock second. The next request and
  decryption can start immediately. The browser controls the actual write time, so disk order can vary.
- Each file gets at most one automatic retry. If dispatch fails, Snap Copy reuses the bytes
  already in memory. It does not fetch or decrypt them again. If both attempts fail, the row
  moves to the top and the batch continues in its original order. Select
  [**Retry download**](docs/screenshots/download-retry.png) to request only the failed files
  using the last batch's mode.
- The summary counts checked files marked **Saved**, including files saved earlier on this page.
  Ignored files are excluded from progress and save counts.
  Download controls are disabled while transfers are in progress, or when no files are checked.
- If all checked files are marked **Saved** or all are marked **Failed**, either batch button asks
  before repeating the selection. If the list changes while the prompt is open, the prompt
  closes. Review the updated list before starting another download.
- During bulk downloads, the app tries to keep the device awake using Wake Lock when available,
  or a video fallback otherwise. This isn't guaranteed to work, but downloads continue if the
  request is refused. The app releases sleep prevention when the batch ends or the page is destroyed.

The [download signal](src/app/download/download-signal.ts) runs up to three requests in parallel
for **Download** and one at a time for **Sequential**. All batches, individual downloads and
retries share one [browser download provider](src/app/download/browser-download.ts) per page.
It sends at most six save requests in any 1.1-second window to avoid dropping rapid downloads.
**Saved** means the app has requested the browser download. Check the browser’s download list
to verify that it finished. Read about [receipts and burn](#sender-recovery-and-receipts) before
downloading files marked with an orange flame.
Standard Share uses the attachment name from `Content-Disposition` when available and falls
back to the listed name. Secure Share uses the locally decrypted name. A file icon takes the
place of a missing or unreadable preview.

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
| ----------------- | ------------: | ------------------: | ---------------: |
| Half of file 1    |           45% |                4.5% |              25% |
| 1 of 11           |           90% |                9.1% |              50% |
| 3 of 11           |           92% |               27.3% |              60% |
| 6 of 11           |           95% |               54.5% |              75% |
| 11 of 11          |          100% |                100% |             100% |

The app averages the two percentages before rounding to the nearest whole percent. Progress
stays at or below 99% until every transfer succeeds. Retrying a file resets only its contribution.
Adding files during a run can lower the percentage because the totals grow. Ignored downloads
are excluded from both totals.

Each queued file has a [Transfer](src/app/transfer/transfer-progress.ts) that tracks its
status and byte progress. Download rows read that status directly. Starting or saving a file
keeps its row in place. A failed file moves to the top without changing the batch order.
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

Select **More options** → **Privacy Policy** to open the policy without leaving the current transfer.
In About, select **Private by Design** below the copyright. Larger screens also show this shortcut
in the footer.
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

With this setting, Standard Share uses `/api/v2`, Secure Share uses `/api/v2/secure` and
support requests go to `/api/v2/mail`. The links people share use `/download/:uuid` and
`/secure/download/:uuid` regardless of the API base URL.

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
For live updates the proxy also forwards WebSocket upgrades. In production, forward
`/api/v2/events` to `/events` with the upgrade headers and the original Origin.
The trusted loopback proxy must set `X-Forwarded-Proto: https`. Allow the WebSocket
origin in the site's CSP `connect-src` and the site origin in the API's
`EVENT_ORIGINS`. Use a single API process for active Reverse Copy transfers.
The development proxy is excluded from the build. See
[CORS and transfer headers](https://github.com/ricardosaracino/snap-copy-ops#cors-and-transfer-headers)
in Snap Copy Ops for production proxy settings.

### Public environment

The browser requests `GET /environment` under the configured API base URL once per page load,
including on direct download and Secure Copy links. [EnvironmentSettings](src/app/environment/environment-settings.ts)
keeps the result in memory across route changes. Prerendering skips the request. The app starts
immediately. Uploads proceed normally while settings are pending or if the request fails, times
out after five seconds or returns invalid values. Files still in the queue use settings that
arrive before their turn.

The [environment endpoint](https://github.com/ricardosaracino/snap-copy-api#public-environment)
returns `maxFileBytes`, `maxFilesPerTransfer`, `maxTransferBytes` and `uploadRetentionMinutes`.
Both modes compare the original file against `maxFileBytes`. Secure Share includes the encrypted
stream header and record overhead when comparing one file against `maxTransferBytes`.
The API checks live file counts, existing files, previews, manifest and storage usage.
The browser continues to use server deadlines for expiration.

### API client

Web 2.2.0 uses the [file UUID contract](handoffs/file-uuids.md) for Standard, Secure and
Reverse Copy. Configure `API_BASE_URL` for API 2.2.0 before deploying to support sender
recovery, receipts and burn settings.

[StandardApi](src/app/api/standard-api.ts) and [SecureApi](src/app/api/secure-api.ts) extend
[TransferApi](src/app/api/transfer-api.ts). The shared methods follow the
[API specification](https://github.com/ricardosaracino/snap-copy-api/blob/main/openapi.yaml).
See [api.models.ts](src/app/api/api.models.ts) for the request and response types.

| Shared method                                    | Observable result                                 |
| ------------------------------------------------ | ------------------------------------------------- |
| `createTransfer(uuid)`                           | Write, receipt and recovery tokens and deadline   |
| `recover(uuid, recoveryToken)`                   | Replacement write, receipt and recovery tokens    |
| `senderStatus(uuid, token)`                      | Files, receipts, deadline and any Secure manifest |
| `checkTransfer(uuid)`                            | Transfer deadline and server time                 |
| `uploadFileEvents(uuid, payload, writeToken)`    | Upload progress and the saved file's metadata     |
| `listFiles(uuid)`                                | Stored file metadata, including thumbnail paths   |
| `downloadFileEvents(transferUuid, fileUuid)`     | Download progress and the final Blob response     |
| `downloadThumbnail(transferUuid, fileUuid)`      | Thumbnail Blob                                    |
| `deleteFile(transferUuid, fileUuid, writeToken)` | `undefined` after file deletion                   |

`StandardApi.thumbnailUrl(transferUuid, fileUuid, large)` builds the Standard preview URL.
Omit `large` for a small thumbnail or pass `true` for a large preview.
`SecureApi.getManifest(uuid)` reads the manifest and `publishManifest(uuid, manifest, writeToken)`
saves it. [EmailApi](src/app/api/email-api.ts) handles `sendSupportEmail(request)` on every route.

Requests start when you subscribe to their Observables. For ordinary shares the first upload
calls `PUT /api/v2/transfer/:uuid` for Standard Share
or `PUT /api/v2/secure/transfer/:uuid` for Secure Share.
Both modes send an empty PUT request. Each response must include the `Transfer-Expires-At`
header and the fields `expiresAt`, `writeToken`, `receiptToken` and `recoveryToken`.
Web rejects incomplete grants. The public listing returns `{ files }` in both directions.
Only the private sender snapshot includes a `receipts` array.
Use the receipt bearer for `GET /transfer/:uuid/status` and receipt tickets. On reload Web reads
`uploadToken` from the URL fragment and sends the request body
`{ "recoveryToken": "<token>" }` to `POST /transfer/:uuid/recover`. The server generates
each token from 32 random bytes and returns the replacement tokens in the response body.
Keep the write and receipt tokens in memory. Only the writer can change `PUT /transfer/:uuid/burn`.

In both directions a full `GET /download/:uuid/:fileUuid` returns the file and
`X-Snap-Copy-Claim` together. Only protected downloads include `X-Snap-Copy-Burn: 1`.
Web keeps the token in memory and requires a complete HTTP 200 response, the listed byte count
and a matching burn setting. It checks the encrypted length and decrypts Secure Copy files locally.
After dispatching the browser download, Web sends the token in the same header on
`POST /transfer/:uuid/claim/:fileUuid/confirm`. Confirmation retries reuse the token without
another download. A failed read, changed burn setting, failed decryption or cancellation before
dispatch releases a known claim with `DELETE /transfer/:uuid/claim/:fileUuid` and the same header.
Claims follow file and transfer availability.
Previews have no claims. Secure Copy adds the `/secure` prefix.
The [sender signal](src/app/upload/sender-signal.ts) keeps the token in memory for one transfer.
The HTTP client adds `Authorization: Bearer <writeToken>` to file uploads, manifest publication
and deletions. Reverse Copy creates the transfer with `POST /api/v2/receive` and uses the same
token for receive status, receive event tickets and stopping writes. The authenticated
`GET /receive/:uuid?mode=standard` or `mode=secure` returns the separate `receiptToken`.
Download requests, download links and their QR codes omit both tokens.

The API returns the file UUID in `uuid`. Use the transfer UUID and file UUID together for
`GET /download/:transferUuid/:fileUuid`, `GET /thumbnail/:transferUuid/:fileUuid` and
deletion. Secure Copy adds the `/secure` prefix. Only Standard Copy supports
`GET /thumbnail/large/:transferUuid/:fileUuid`. A failed lookup stays in the same mode
and uses the same identifiers on retry.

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

A successful upload returns one `FileResponse`. Recipients get a `ListFilesResponse` with
the same objects in its `files` array. Uploads, listings and sender status use the
[same validation](src/app/api/api.models.ts). Each file needs a `uuid`, a nonempty `filename`,
a `burn` boolean, a nonnegative integer `size` in bytes and both `thumbnailUrl` and
`thumbnailLargeUrl`. Use `null` for an unavailable thumbnail. Web rejects duplicate file UUIDs
within a listing, including case variants. A missing or invalid `expiresAt` timestamp makes
that file unavailable without affecting other rows. Preview paths indicate availability. Web builds each
request from the configured base URL and the two UUIDs. Standard Copy displays `filename`
directly. Secure Copy keeps the encrypted `filename` for the worker.

Only protected uploads send `X-Snap-Copy-Burn: 1`. Standard uploads send the original `File`
under the multipart field `file`. Secure uploads send
an encrypted Blob under `file` and an optional encrypted `thumbnail`. Both modes support empty
originals. Let the browser set the multipart boundary. The app configures `HttpClient` with
`withXhr()` for upload progress. Sending the same stored filename to the same group replaces
that file in the API. The picker filters out duplicate display names.

Downloads keep the `Content-Disposition` and `Content-Length` headers. The calling code handles
saving the Blob. To delete a file, the client sends `DELETE /upload/:transferUuid/:fileUuid` under the
current mode's API base URL with no body. A successful deletion returns HTTP 204. Missing files
and repeated deletions return HTTP 404. **Delete all** sends one request per completed upload,
one at a time, and leaves the transfer open for new uploads. Uploading, replacing or deleting
files requires an active write token. Reverse Copy includes it in the private upload link.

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
About, Release Notes and Privacy Policy share the
[information dialog](src/app/dialogs/information-dialog/) for layout, keyboard focus and the Close
button. Opening these dialogs keeps the current route and transfers intact. **Share Files** and
**Receive Files** reuse the [QR code and link controls](src/app/transfer/share-dialog/).
Upload removals and repeat downloads share a
[confirmation dialog](src/app/transfer/transfer-confirmation-dialog/). The key prompt and
passphrase word list load only when Secure Copy asks for a key.

Secure Copy, Receive Files, Send Files and Share Files use 24px of padding and a 16px gap
below the heading. Align the cards at the top and let their content determine the height.
Place errors above the affected inputs and before the action buttons.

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
into `privacy-policy/index.html`. All other routes, including private transfer links, use the
`index.csr.html` client shell. The frontend needs a static file server, and the API runs separately.

Search engines can index the homepage and privacy policy, which use `https://snapcopy.cc/` and
`https://snapcopy.cc/privacy-policy` as their canonical URLs.
Secure pages, sender management pages, download pages and the client shell use `noindex, nofollow` and omit canonical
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
The header and browser tabs use `icon.svg`, with `favicon.ico` as the fallback for tabs.
Home-screen shortcuts use the 1024 × 1024 `icon.png` as the Apple touch icon. The footer uses
`public/snap-scrape.svg` for Snap Scrape.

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

Use the [matching Ops configuration](https://github.com/ricardosaracino/snap-copy-ops#delivery-checks)
for API 2.2.0. Verify an HTTP 101 upgrade at `/api/v2/events` and a fresh ticket after
reconnection. A rejected ticket alone does not establish that the transfer has ended.
The Web app renders dialogs and the shared Secure Copy key form directly.

Before deploying Web 2.2.0, run the [project checks](#commands-and-checks) and verify the
[file UUID contract](handoffs/file-uuids.md#rollout-and-acceptance) at the configured `API_BASE_URL`.
Check the [production routing](https://github.com/ricardosaracino/snap-copy-ops#production-layout)
and deploy Web with the API that implements the current contract. If you roll back, restore
the Web build and API routing together. Transfer links, QR codes and the Secure Copy v2 format stay the same.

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

The [Snap Copy Privacy Policy](PRIVACY.md) explains link access, retention, local copies,
browser downloads, receipts, burn and support messages. The
[standalone page](docs/screenshots/privacy-policy.png) and
[in-app dialog](docs/screenshots/privacy-dialog.png) display the same text.

## License

[MIT License](LICENSE) · Copyright © 2026–2027 Ricardo Saracino

Third-party dependencies retain their own licenses and copyright notices. The application license
does not change the ownership or licensing of files uploaded through Snap Copy.
