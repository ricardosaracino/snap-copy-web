# Changelog

## Unreleased

### Improved

- Show specific upload messages for file size, transfer size, file count, storage, long filenames and busy servers in both modes. Keep messages above the list and fall back to HTTP status messages when details are unavailable.
- Skip files that exceed the published size limits before queueing or encryption. Continue with the other files and keep rejected files out of totals and retries.

### Technical Changes

- Fetch public settings once per browser session from `GET /api/v2/environment` without blocking startup or prerendering. Keep retry behavior based on HTTP status.
- Update the version shown in **About** to 2.0.1 and synchronize the npm lockfile.
- Group app-wide dialogs, environment settings, file components and transfer helpers by feature. Rename the privacy dialog to `PrivacyPolicyDialog` to distinguish it from the routed page.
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
