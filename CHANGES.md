# Changelog

## Unreleased

### Technical Changes

- Update the app version shown in **About** to 1.2.0 and sync the npm lockfile.
- Document the [Secure Transfer plan](./docs/secure-transfer-handoff.md) for shared upload and download pages, passphrase handling and client-side encryption.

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
