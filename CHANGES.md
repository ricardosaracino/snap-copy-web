# Changelog

## Unreleased

### Added

- Support **Burn all**, individual flame controls and live sender receipts on Standard and Secure Reverse Copy transfers.

### Fixed

- Load both header menus on first use. Keep their buttons immediately available and render dialogs and key prompts directly.
- Reject invalid download addresses before opening a key prompt or contacting the API. Require UUID v4 file IDs.

- Point the Android download at the current repository and refresh the desktop and mobile screenshots.
- Scope the upload test UUID generator to its own Angular test fixture.
- Render dialogs and Secure Copy prompts directly. Recheck expired event tickets, ignore stale end events and preserve cancellation for queued uploads and downloads.
- Keep sender status, burn, access and refresh warnings inside the upload and download cards. Show Secure Copy loading and error messages in the key card.

### Breaking Changes

- Use a files-only listing and require a claim on all original downloads. QR senders obtain a separate receipt token from receive status. Deploy with the matching API.

## [2.2.0] - Draft

### Added

- Reopen the same editable transfer after a refresh. Restore uploaded files, burn settings and receipts with a rotating private sender link. Secure Copy asks for the original key.
- Show live download receipts and transfer totals for Standard and Secure Copy. Confirm the original file only after checking its size, decrypting when required and requesting the browser download.
- Enable burn per file or with Burn all. Show the flame beside each download status and remove burned files from both lists while preserving totals.

### Improved

- Restore available thumbnails when reopening a transfer, including Secure Copy previews after unlocking.
- Keep the toolbar and other files available when changing one burn setting. Refresh live burn changes without displaying download progress.
- Keep the flame visible and disabled on upload rows when burn settings cannot change.
- Show Burned or Deleted in red on disabled rows for one second. Clear previews and update the active transfer immediately.
- Keep transfer instructions below the heading as files change. Show empty-list guidance at the top left of the download card and keep space above the summary when the toolbar disappears.

### Fixed

- Finish each sender status request before checking for newer receipts. Stop pending checks when access ends.
- Pause fallback checks in hidden tabs and keep their schedule through repeated reconnect attempts.
- Correct the refresh instructions in About and the public guide. Explain how to reopen a sender link and which uploads must be selected again.

### Removed

- Remove folder selection and direct disk writes. Individual, parallel and sequential downloads use the browser’s download manager. A canceled save or a blocked download can still consume a burn file after dispatch.

### Security

- Keep the sender token in the private `#uploadToken=` URL fragment and out of download links and QR codes. Replace all three sender tokens on redemption.
- Refresh the locked ESLint dependencies for minimatch and its glob matching helpers.

### Breaking Changes

- Read the claim token from the original download GET and require `burn` on every file response. Use the same token for confirmation or release while the file and transfer remain available.
- Require a transfer deadline on creation, distinct write, receipt and recovery tokens on creation and redemption and a subscription kind for event tickets. Deploy Web with the current API.

### Technical Changes

- Separate the shared WebSocket transport, event validation and subscription management. Ignore change events for a different subscription kind.
- Clarify Git permissions and track each handoff in the [status index](handoffs/README.md).
- Align README navigation and privacy formatting. Add [agent instructions](AGENTS.md#start-here) for routing, transfer events and policy rendering.
- Synchronize the application and lockfile versions at 2.2.0.
- Validate file sizes and nullable preview paths consistently across upload responses, sender status and download listings.
- Use one browser save queue for individual, parallel and sequential downloads. Remove the obsolete provider selector.
- Process removals per snapshot and release preview references while preserving row order.
- Consolidate transfer fixtures, test key entry through the upload form and refresh the screenshots and architecture diagram.

## [2.1.2] - Draft

### Fixed

- Treat a replacement as a new file even when its name, size and expiry are unchanged. Release the previous preview and reset the file's selection and save status.
- Keep delayed deletions tied to the original upload so they cannot remove a replacement. Retire the old upload row and its preview when the API replaces a stored file.
- Dismiss a confirmation when its file list changes. A repeat download cannot include files that arrived after the prompt opened.

### Breaking Changes

- Require the [file UUID contract](handoffs/file-uuids.md) for Standard, Secure and Reverse Copy. Configure the matching API before rollout. Uploads and listings must return `uuid` and file requests must accept both the transfer UUID and the file UUID.

### Technical Changes

- Keep the encrypted filename separate from the file UUID in Secure Copy. Preserve the v2 manifest, encryption context and multipart names across retries.
- Track the next file deadline across uploads and update only the affected upload row after a deletion.
- Share upload fixtures and support form assertions across tests. Cover replacements, stale confirmations and clock changes.
- Refresh the desktop and mobile screenshots and distinguish implemented Web behavior from planned gallery changes in the handoffs.
- Synchronize the application and lockfile versions at 2.1.2.

## [2.1.1] - Draft

### Improved

- Label successful uploads **Uploaded** and successful downloads **Saved** in both transfer modes. Count files saved in the download summary and use the same wording when confirming repeat downloads.
- Rename the upload queue’s **Cancel** and **Continue** buttons to **Pause** and **Resume**. Use 18px circled pause, play and × icons for **Pause**, **Resume** and **Delete all**.
- Show **Retry upload** in the toolbar only while failed files remain. Keep the separate retry for saving Secure Copy encryption details.
- Place **Sequential** to the left of **Download** in the toolbar and keyboard tab order.
- Give the Home logo the same hover highlight as the menu buttons. Enlarge the click areas for navigation and footer controls. Keep the background of **Private by Design** transparent on hover.
- Explain where to choose files, scan a QR code and enter the Secure Copy key in each transfer menu option. Use 16px labels and 13px descriptions.
- Use 28px icon boxes in transfer card headings and 32px icons in the menu. Point the Secure Copy shield up for sending and down for receiving.
- Place scanning instructions and the sender’s upload deadline above the QR code. Show the deadline directly below the instructions in the key prompt and received file list.
- Check for the first upload automatically if live updates fail. Keep **Refresh** available in the key prompt and file list without showing a connection notice.

### Fixed

- Disable **Retry download** when the API confirms the transfer has expired. Keep retries available for temporary access or file list errors.

### Removed

- Remove **Standard share** and **Secure share** from the download toolbar. Keep sharing on the upload page and the private upload QR code in **Receive Files**.

### Technical Changes

- Use each transfer's status for both download rows and progress. Keep rows in place during successful saves and release old batches when the file list changes.
- Share completion labels between file rows and summaries. Use the same link for QR codes and clipboard actions, and centralize write-token headers across API clients.
- Derive upload, download and support email types from their signals. Share route settings, page setup and transfer deadline checks across Standard Copy and Secure Copy.
- Route all client-rendered pages through one fallback. Configure parallel downloads alongside the other save options and reuse the browser save queue.
- Consolidate dialog, browser download and Secure Copy test helpers. Test server clock differences and reject expired or malformed transfer headers in both modes.
- Update the screenshot gallery, architecture diagram, discovery metadata and help text for transfer controls and retries.
- Synchronize the application and lockfile versions at 2.1.1.

## [2.1.0] - Draft

### Added

- Receive files from a phone with Reverse Copy in Standard Copy or Secure Copy. The **Receive Files** card shows a private QR code and a reminder to keep the page open. Select **Cancel** there or in the Secure Copy key prompt to return home.
- Show how long the sender can add files on a separate line on the QR card, in the Secure Copy key prompt and above the received files. Hide the deadline when uploads close. Omit sharing and start or stop controls from received file lists in both modes.
- Place **Cancel** on the left and **Copy link** on the right in **Receive Files** and **Share Files**. Copy the QR code’s URL without displaying it, show **Copied** on success and allow another attempt if clipboard access fails.
- Document proposed Web features and their acceptance tests in the [implementation handoffs](handoffs/README.md).

### Improved

- Give each transfer option a description and a distinct icon. Show the selected mode with a dropdown chevron in the header. On small screens, show a larger icon beside the main menu.
- Align the top edges, headings and padding of **Secure Copy**, **Share Files** and **Receive Files**. Show both QR codes in the same position and let each card fit its content. Use the same card layout in **Send Files** when checking an upload link or reporting an incomplete or unavailable link.
- Show Secure Copy and Support errors above the affected fields and clipboard errors above the QR card buttons. Document error placement in the UI guidelines.
- Keep the receiving page title visible while waiting for encrypted files. Switch to **Secure Copy** when the key prompt opens.
- Keep selections, download results and previews for unchanged files when a sender adds more files. Secure Copy decodes only new and replaced filenames. Cancel removed previews and release their object URLs.

### Technical Changes

- Start receiving directly in either mode without a startup feature check. Use the transfer's write token for the upload QR code, status checks, event tickets and stopping writes. Confirm the Secure manifest before uploading from a scanned link.
- Keep navigation, footer links, About content, status styling and dialog copy in their HTML templates. Document the convention in the project instructions.
- Load the shared WebSocket service with the download route. Renew subscriptions with fresh tickets after reconnecting. Enable proxy upgrades for `/api/v2/events` and document production connection requirements.
- Combine incoming changes during an active listing or download batch. Skip rebuilding identical listings and keep manual refresh available when live updates fail.
- Share validation for transfer IDs, credentials and private upload links. Cover malformed responses, blocked links, reconnects and preview cleanup in both transfer flows.
- Refresh the screenshot gallery, architecture diagram, help text and discovery metadata for sending and receiving files.
- Synchronize the application and lockfile versions at 2.1.0.

## [2.0.3] - Draft

### Added

- Reopen the transfer link and QR code from the download toolbar with **Standard share** or **Secure share**. Download selections do not change which files the link shares.

### Improved

- Use sentence case for button labels, including **Delete all** and **Generate passphrase**.
- Label retry actions **Retry upload** and **Retry download** and keep them on the inside of the left toolbar group. Switch both toolbars to icons before the longer labels wrap.
- Rename **Choose** to **Choose files** and replace the plus sign with a folder icon.
- Keep **Continue** disabled until the recipient enters at least four characters in Secure Copy. Skip the length warning for incomplete keys.
- Hide **Private by Design** in the mobile footer and place it below the copyright in About on all screen sizes.

### Technical Changes

- Document the requirement to keep client-side user data and application state in browser memory, except for downloads the user requests.
- Reuse the Share button and QR dialog on both transfer pages. Update the architecture diagram and toolbar screenshots.
- Expand the UI guidelines in `AGENTS.md` to cover design system reuse, button casing, transfer controls, accessibility and visual regression checks.
- Update the commit message guidelines to cover all staged, unstaged and untracked changes by default.
- Require an explicit request before using Angular `@defer` or RxJS `defer()` for optimization.
- Move the upload Retry button settings into the template and document the convention for Optimus UI pass-through settings.
- Update the transitive dependencies `dom-serializer`, `entities` and `domutils` in the lockfile.
- Fix project formatting and lint errors.
- Synchronize the application and lockfile versions at 2.0.3.

## [2.0.2] - Draft

### Added

- Add **Sequential** beside **Download** for multi-file transfers. Its down arrow above three lines identifies the action on phones. Save files in list order and keep the selected mode through confirmation and retries.
- Let recipients choose a folder for each sequential batch in supported browsers. Wait for each file to close and number duplicate filenames to preserve existing files. Cancelling the picker leaves the selection and earlier results intact.

### Improved

- Sort each upload batch by last modified time, oldest first. Preserve selection order for ties and show new batches above earlier ones without interrupting the upload queue.
- Download up to three files at once in Standard and Secure Share. Keep the list stable as transfers finish and move failed files to the top without changing the active batch order.
- Start the next sequential request immediately. Give consecutive saves separate clock seconds to reduce ties in File Explorer's **Date modified** column. Count transfer and decryption time toward the wait.
- Explain browser downloads, folder permissions, and local copies in the [Privacy Policy](PRIVACY.md). Refresh the README, architecture diagram, and screenshots.
- Show guidance about the download URL, expiration, and removed files when a list is empty or fails to load.

### Fixed

- Pace browser save requests across batches and retries so Chromium does not drop files when many small downloads finish at once.
- Reuse the downloaded bytes for an automatic save retry. Avoid a second request or decryption when only the local write failed.

### Technical Changes

- Separate parallel browser downloads, sequential browser downloads, and folder writes into providers. Keep the two buttons in the download template and serialize Secure Share previews between batches.
- Share row updates, avoid redundant list copies and lookups, and test save failures, expiry, cancellation, ordering, and retries in both sharing modes.
- Standardize project formatting and synchronize the application and lockfile versions at 2.0.2.

## [2.0.1] - Draft

### Added

- Add **Cancel** beside **Continue** during Secure Copy setup. Clear both key fields and return to Standard Copy.
- Add **Private by Design** to the footer and About to open the Privacy Policy without leaving the current transfer. Update About to explain pausing uploads, reusing links and keeping keys on the device.
- Add **Cancel** and **Continue** beside **Standard Share** and **Secure Share**. Match the primary button style and use a double right chevron for **Continue**. Stop the current upload and pause the queue, then restart the interrupted file and continue in order without resending completed files.
- Add **Delete all** when uploads are idle or paused. After one confirmation, clear pending and failed files locally and send one delete request per completed file, working from the bottom of the list up. Keep files that could not be deleted available for retry.

### Improved

- Ask before removing an individual file or clearing the upload list. Explain which files will be deleted from the server and focus **Cancel** by default.
- Use the same share icon for **Standard Share**, **Secure Share** and the **Share Files** heading above the QR code. Disable the share button and show a spinner during uploads. Allow sharing confirmed files while the queue is paused.
- Replace the bulleted list icon on **More options** with three horizontal lines.
- Show specific upload messages for file size, transfer size, file count, storage, long filenames and busy servers in both modes. Keep messages above the list and fall back to HTTP status messages when details are unavailable.
- Skip files that exceed the published size limits before queueing or encryption. Continue with the other files and keep rejected files out of totals and retries.
- Clarify the Secure Copy instructions. Tell senders and recipients that the key stays on their device. Explain the four-character minimum, matching key requirement and recommendation to use 16 or more characters. Tell recipients which key unlocks the files.
- Use title case for **Generate Passphrase** in Secure Copy.
- Update the [Privacy Policy](PRIVACY.md) to explain link reuse after Delete All, cancelled uploads, downloads already in progress at expiration, local passphrase generation and support messages.
- Use Tailwind v4 fuchsia 400 (`#ED6AFF`) for primary buttons, icons, links, progress bars, desktop scrollbars and focus outlines. Keep `#09090B` text and icons on filled primary buttons and lighten the background slightly on hover and press.
- Refresh the Snap Copy and Snap Scrape icons. Use the Snap Copy SVG for browser tabs with an ICO fallback and the PNG for the Apple touch icon.
- Use a single 1200 × 630 JPEG for Open Graph, Twitter cards and structured data. Update the preview description to match the new artwork.
- Match the upload and download toolbar spacing. Show only the button icons on phones and keep their labels available to screen readers. Use 8px corners on filled and outlined buttons and transfer cards.
- Restore circular hover, press and focus areas for inset icons, including file selection, dialog controls and key visibility. Keep labeled inset controls pill-shaped.
- Remove the backgrounds from transfer status badges while preserving their text colors and spacing.
- Match the padding, rounded corners and keyboard focus outline of Support fields to the Secure Copy key fields.
- Match all modal dialogs to the 16px corners of the Secure Copy key prompt.
- Shorten **Relock files** to **Relock** and give it the same filled primary style as **Download**.
- Use the same filled **Retry** button as uploads for file list errors and failed downloads. Place it first in the download controls, before **Relock** in Secure Copy.
- Give **Retry Secure Share** the standard button size and refresh icon.
- Show **Completed** and the file's expiration time directly from each Standard or Secure upload response. Remove the sender's file listing requests, verification status and expiration retry controls.
- Style **Close** and **Cancel** in dialogs as black secondary buttons with white text. Lighten the background and border on hover and press.

### Fixed

- Remove the duplicate alert dialog role from file removal and repeat download confirmations.
- Skip completed files when downloading the rest of a selection in Standard and Secure Share. Ask before repeating a completed selection, even after individual downloads or retries.

### Breaking Changes

- Read the file identifier supplied separately from the filename in Standard and Secure upload responses and listings. Deploy the web app with the matching API. Existing file URLs and stored names stay the same.

### Technical Changes

- Limit agent changes to the web repository unless the user explicitly includes another repository in the current task.
- Fetch public settings once per browser session from `GET /api/v2/environment` without blocking startup or prerendering. Keep retry behavior based on HTTP status.
- Update the version shown in **About** to 2.0.1 and synchronize the npm lockfile.
- Group app-wide dialogs, environment settings, file components and transfer helpers by feature. Rename the privacy dialog to `PrivacyPolicyDialog` to distinguish it from the routed page.
- Track new upload deadlines without rebuilding the full list. Release each local image preview URL when its file expires.
- Calculate download counts alongside row availability and prepare each download batch in one pass.
- Share upload queue cleanup, footer link rendering, informational dialog controls, confirmation dialog test helpers and browser URL mocks.
- Keep shared test helpers and their Vitest dependencies in the test TypeScript project.
- Remove the unused whole-transfer delete method and redundant Secure Share worker fields. Keep one delete request per completed file.
- Document the API as the source of transfer limits and deadlines. Show manifest publication and transfer access checks in the README architecture diagram and require updates when the architecture changes.
- Add screenshots of uploads, sharing, downloads, Secure Copy and both Privacy Policy views to the README.
- Fix formatting in Secure Share code, configuration files, Android App Links metadata and documentation so lint and Prettier checks pass.

## [2.0.0] - Draft

### Added

- Add **Secure Share** to encrypt files, filenames and image previews in the browser. Recipients need a separately shared transfer key to open files from a link or QR code.
- Generate a six-word passphrase or enter and confirm a key. Recommend at least 16 characters, accept a minimum of four and remind senders that Snap Copy can’t recover the key.
- Add eye icons to check each entry and field-specific errors for length and mismatched keys. Enable **Continue** for matching, valid entries and show a spinner while processing the key.
- Let recipients select **Relock files** to hide the gallery and require the key again.
- Switch between **Secure Copy** and **Standard Copy** from the header without reloading the document. Select the Snap Copy logo to start a new upload in the current mode.
- Open [Snap Scrape in the Chrome Web Store](https://chromewebstore.google.com/detail/snap-scrape/phjhhaebghiidafogammhkgmnodakgfa) from the footer.
- Open **Release Notes** from the menu without leaving a transfer. The dialog shows each version’s changes from [CHANGES_STORE.md](CHANGES_STORE.md).

### Improved

- Let the API enforce file size, filename length, file count, transfer size and storage limits in both modes. Remove rejected files from the list, totals and retry queue. Keep each filename and explanation visible until the next selection.
- Distinguish rejected uploads from failed uploads. Explain missing responses, timeouts and gateway errors and keep failed files available for retry.
- Show each file’s local expiration time and keep its one-hour availability independent of later uploads. Enable sharing once the API confirms at least one available file and any required encryption details are saved.
- Label **Standard Share** with an open lock and **Secure Share** with a closed lock. Explain link access, sender permissions and key handling in the upload instructions, **About** and the [privacy policy](PRIVACY.md).
- Make the mode switch and **More options** icons larger and hide the welcome title and switch label on narrow screens. Group **Android App**, **Windows App** and **Snap Scrape** in the footer with labels on wide screens and tooltips for each link.
- Use color-coded counts and status badges for uploads and downloads. Exclude ignored downloads from counts and progress. Show inline errors and warnings and use the same circular arrow for retries in both directions.
- Expand the drop zone and download panel to fit the window. Keep a minimum drop zone height on small screens, let long lists scroll and bring new transfers and key prompts to the top.
- Load **About**, **Release Notes**, **Privacy Policy** and **Support** individually on first use. Keep the standalone privacy policy prerendered.
- Reduce the initial download by including only the Aura tokens and Open Sans weights in use. Limit Tailwind scanning to application sources.
- Refresh progress and secure image previews independently of the file list. Reuse the completed upload lookup until files or expiration times change.

### Fixed

- Cancel queued uploads without reporting file failures when the sender leaves during transfer creation.
- Skip folders while accepting individual files dropped alongside them.
- Keep rows, previews and counts visible while deletion is pending. Show a spinner on the affected file, treat an already missing file as removed and allow another attempt after other errors.
- Show **Unable to verify** when an expiration check fails without a previously confirmed deadline. Let senders retry the check without uploading again.
- Mark files with missing, invalid or past deadlines as **Expired**. Hide previews and skip those files during downloads and retries. Cancel pending secure previews and release their local URLs.
- Return senders to a blank key prompt when a secure transfer expires. Show **Secure Copy** in the tab while entering a key and restore the upload or download title once it’s accepted.
- Show **Try again** for listing failures in both modes. Let recipients retry an unlocked Secure Share listing without reentering the key.
- Reject malformed file tokens and invalid listing metadata in both modes. Reject missing encrypted downloads and malformed JSON manifests before sending them to the worker.
- Keep batch downloads working when the browser cannot start sleep prevention.
- Keep support submissions locked until the app checks the response and updates the form.
- Omit homepage canonical and Open Graph URLs from the initial HTML for private links. Keep titles and social previews consistent across navigation.
- Keep decorative icons out of the accessible names for **Choose**, **Retry** and **Try again**. Use supported Tailwind font sizes for the mode switch and footer labels.

### Removed

- Remove success pop-ups after uploads, downloads and support requests. Close the support dialog on success and keep the form open if sending fails.

### Security

- Require a sender token for uploads, manifest publication and deletions. Keep it in memory and exclude it from links, QR codes and read requests.
- Encrypt filenames, originals and locally generated previews in a dedicated worker. Verify the entire encrypted stream before saving a file.
- Clear credentials and keys and cancel requests on lock, expiration, navigation or page exit, including when the browser caches an upload page. Ask password managers to ignore key fields.

### Breaking Changes

- Change the public API base from `/api` to `/api/v2` for both sharing modes and support email. Replace old `API_BASE_URL` overrides and rebuild before switching Nginx. The paths in shared links stay the same.
- Stop new transfers, let existing transfers expire and deploy matching web, API and proxy versions together. Both modes require UUIDs and sender credentials for changes. Earlier secure manifests and file formats are incompatible.
- Apply the [worker and page security headers](https://github.com/ricardosaracino/snap-copy-ops#csp-compatibility) before serving the build. Exclude every HTML entry point from third-party script injection because the app shares a document across routes.

### Technical Changes

- Move production Nginx configuration, deployment, verification and rollback to [Snap Copy Ops](https://github.com/ricardosaracino/snap-copy-ops). Keep the local proxy, public API setting and CSP placeholder checks in the web project.
- Share HTTP methods through `TransferApi`, with `StandardApi` and `SecureApi` selected by route. Send support requests through `EmailApi`. Test the shared HTTP contract, status handling and retries in both modes.
- Move sender credentials, worker lifetimes, manifest retries, preview scheduling and sharing eligibility into feature signals. Document the [architecture](README.md#architecture) and the division of responsibilities in [AGENTS.md](AGENTS.md).
- Create transfers on the first upload with a bodyless `PUT /api/v2/transfer/:uuid` or `PUT /api/v2/secure/transfer/:uuid`. Read `expiresAt` and `writeToken` from the response.
- Track `Transfer-Expires-At` and the server clock. Require a future deadline before unlocking Secure Share. Update sender deadlines after successful writes and recheck access with a read-only `HEAD` before ending a session.
- Publish the JSON manifest in parallel with the first file. Retry publication independently and fetch the manifest before listing secure files. Reuse encrypted filenames and bytes on upload retries and remove files and previews in one request.
- Add `libsodium-wrappers-sumo` and the English word list from `@scure/bip39`. Load the key prompt and word list on demand. Document the [v2 format](README.md#secure-share-v2-format) and cover compatibility and session lifetimes in tests.
- Transfer the user secret to the worker without copying its buffer. Avoid a redundant byte copy per file record and distinguish worker errors from successful results in TypeScript.
- Share file details, status badges, summaries and retry progress across both pages. Compute download counts and queue activity in one pass. Announce counts in a live region and warnings and errors as alerts.
- Consolidate header and footer links and remove unused transfer state, toast providers and theme tokens.
- Check metadata across route changes and validate scripts in nested templates without collecting a second array of page elements. Update `llms.txt` and `.well-known/ard.json` to distinguish the two sharing modes.
- Enforce consistent spacing between imports, component metadata and provider entries with Prettier, ESLint and Stylelint. Apply project formatting to configuration, styles and public metadata.
- Preserve LF line endings in Git checkouts on all platforms, matching the API and Ops repositories.
- Add `npm run check` to run formatting checks, lint, configuration tests, unit tests and the production build with CSP validation.
- Update the version shown in **About** to 2.0.0 and synchronize the npm lockfile.

## [1.0.1] - Draft

### Added

- Share files without an account. Choose or drop files up to 100 MB each, then send a link or show a QR code once the first upload finishes.
- Preview images, remove uploaded files, and download individual files or a selection. Unchecked files are marked **Ignored** and excluded from retries and progress totals.
- See file sizes and local expiration times in upload and download lists and file previews when the server provides them.
- Download the Android app from the footer. Supported links can open directly in the installed app through Android App Links.
- Contact support from the menu or footer, check the version and UTC build time in **About**, and read the privacy policy in the app or at [`/privacy-policy`](https://snapcopy.cc/privacy-policy).

### Improved

- Track each file and the overall transfer. The progress bar gives equal weight to file size and file count and reaches 100% only when all transfers succeed.
- Retry failed transfers once automatically. If a download still fails, the batch continues and you can retry just the failed files.
- Keep the device awake during batch downloads when the browser allows it.
- Use slimmer desktop scrollbars while retaining native scrollbars on touch devices and in high-contrast mode.
- Update the image and descriptive text shown when sharing Snap Copy on social platforms.

### Fixed

- Fix the broken Windows download link in the footer. It now opens [Snap Copy in the Microsoft Store](https://apps.microsoft.com/detail/9n5r51nhg5rn?hl=en-US&gl=CA).

### Security

- Validate Content Security Policy nonce placeholders in generated HTML after each production build. Before deploying, configure the web server to replace the placeholders and send a matching CSP header on every HTML response.
- Publish a security contact at `/.well-known/security.txt`.

### Technical Changes

- Rename the npm package and Angular project from `snap-copy` to `snap-copy-web`. Update deployment scripts to copy the entire `dist/snap-copy-web/browser/` directory, including `.well-known/`.
- Prerender the homepage and privacy policy. Serve `/privacy-policy/index.html` for the policy route and the client shell for download links. The policy page and dialog share `PRIVACY.md` at build time.
- Share progress calculations between uploads and downloads, cache queue totals, and release temporary image URLs when previews are discarded.
- Extend linting to scripts, integrate Prettier with ESLint, and expand tests for transfers, accessibility, and build configuration.
