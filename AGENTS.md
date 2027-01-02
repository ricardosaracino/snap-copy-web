# Agent instructions for Snap Copy Web

## Start here

[README](README.md) · [Privacy policy](PRIVACY.md) · [License](LICENSE) · [Handoffs](handoffs/README.md) · [Changelog](CHANGES.md)

Run `git status --short` and review the relevant diff before editing. Preserve unrelated changes.

| Task              | Where to start                                                                                                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routing and modes | [Routes](src/app/app.routes.ts) select the API provider. Trace [uploads](src/app/upload/) and [downloads](src/app/download/) through the shared [transfer controls](src/app/transfer/). |
| Live updates      | Follow [TransferEvents](src/app/transfer/transfer-events.ts) into [Receive](src/app/download/receive-signal.ts). Check reconnect and expiry in both modes.                              |
| Privacy           | [The parser](src/app/privacy-policy/policy-document.ts) supplies the page and dialog. Keep the exact title, ISO date, six stable IDs and email autolink.                                |
| Verification      | Use [commands and checks](README.md#commands-and-checks). Run `npm run check` for app changes. Exercise the affected flow with disposable files.                                        |

These instructions apply throughout this repository. Follow the project configuration for formatting
and the Angular guidance below when adding or changing application code.

## Current contract and clean deployments

- No backward compatibility and no migrations. Keep one current API, event protocol, client
  format and complete database schema. Remove superseded code, adapters and examples.
  Update tests and affected documentation in the same change. Never negotiate a legacy format.
- Coordinate breaking changes across the suite. Every API deployment or rollback starts
  with empty transfer storage and the target schema. Follow the
  [Ops reset procedure](https://github.com/ricardosaracino/snap-copy-ops/blob/main/handoffs/sqlite-wal.md).
  Ordinary restarts reuse the current store. Never reset on startup or erase users’ saved copies.
- In Snap Copy Web, use Angular `@defer` only for the header's popup menus. Keep the
  triggers available immediately and open the requested menu on the first click or keypress.
  Render dialogs, key prompts and transfer views directly. Never use RxJS `defer()`.
  Cover cancellation, cleanup and retries in tests.

## Git permissions

- Leave edits unstaged for review by default. A request to commit authorizes staging and committing the requested work. A request to push also authorizes the necessary commit and a normal push to the requested branch, including `main` when specified.
- Apply permission only to the repositories and changes in the current request. For a multi-project request, check each repository separately. Preserve unrelated staged, unstaged and untracked work.
- Review the diff, run applicable checks and verify the destination before pushing. If the remote advances, inspect the new commits and revalidate the combined result. Verify the remote commit and report any failed or skipped checks.
- Get separate explicit authorization for history rewrites, force pushes, tags, releases, signing, store submissions and deployments. A Git push alone grants none of these permissions.

## Handoff lifecycle

Use the [handoff index](handoffs/README.md) as the source of status. Read the relevant brief and check the current branch before resuming work. Keep one row per brief and update it in the same change as the work.

- **Planned** records a proposal. **In progress** means work has started. **Blocked** names the dependency and what would unblock it.
- **Partial** separates working behaviour from outstanding scope. **Implemented** requires a link to the implementation or delivered document and verification evidence. Record release status separately.
- **Archived** retains the history of a retired or superseded item. Link its replacement or explain why it ended. Reopen the existing item if work resumes.

For a new brief, use `handoffs/<topic>.md`. Record the goal, owning component, current behaviour, remaining work, relevant files, checks and results, and the next concrete action. Keep secrets and personal data out of examples. Use the existing guide directly when it already covers the topic.

## Project scope

- Work in `snap-copy-web` only by default. Change another repository or run its tools only
  when the user explicitly includes that repository in the current task. This applies to
  the API, Ops and every other project, including their documentation.
- Permission covers only the requested work and ends with that task. Never carry it forward
  to a later request. “Continue” keeps the current scope. “All instances” means all instances
  within the authorized repositories. A shared API contract does not expand that scope.
- When another project needs a matching change outside the current scope, finish the Web work
  and report the dependency. Leave that project for its own maintainer.
- When a change affects the architecture shown in the [project README](README.md#architecture),
  update the Mermaid diagram and accompanying text in the same task. Check node names, connections
  and API paths against the implementation and verify that the updated diagram renders.
- When the user explicitly includes Ops in the current task, follow `../snap-copy-ops/AGENTS.md`.
  Update the relevant sections of `../snap-copy-ops/README.md` for changes to production settings,
  deployment, verification or rollback. Preserve existing edits and use placeholders for secrets.
- Apply the same Git permissions to Ops when the request includes it. Report any remaining cross-project work.

## Application responsibilities

- Always keep client-side user data and application state in browser memory only. This includes
  keys, write tokens, files, previews, transfer queues, form values and preferences. Never persist
  them in localStorage, sessionStorage, IndexedDB, cookies, the Cache API or other device storage.
  Release references and revoke object URLs when no longer needed. Only write files to disk for
  downloads the user requests. This rule does not change the documented API flows.
- Keep API clients focused on HTTP. Build URLs, headers and request bodies, preserve HTTP status
  codes and return typed observables for callers to subscribe to. Keep transfer state out of clients.
- Put core logic in feature signals such as `uploadSignal` and `downloadSignal`. They own session
  setup and cleanup, queues, retries, cancellation and derived UI state. Use focused
  helpers for shared logic and keep cryptographic work in the worker.
- Keep components focused on the UI. Forward user actions to signals, render their state and manage
  dialogs, widgets and DOM interactions. Expose decisions such as whether sharing is allowed as
  computed signals so components do not repeat transfer rules.

## API compatibility

- Never support backward compatibility. Keep one current contract across Standard and Secure Copy.
- When a contract changes, remove superseded headers, fields, routes, feature negotiation and
  fallback behavior. Update the implementation, tests, examples and handoffs together.
- Validate required fields at contract boundaries. Reject incomplete requests and responses.
  Keep distinct workflows such as Reverse Copy explicit. Never infer them from missing data.
- Report required changes for clients outside the authorized scope. Do not add temporary support
  for outdated clients, API versions or storage formats.

## Standard and Secure transfers

- The API is the source of truth for validation, limits, retention and transfer availability.
  Never copy server defaults into the web app. Use the API's file and transfer deadlines for expiry.
- Load public settings from `GET /environment` under the configured API base URL. Only use valid
  API values to skip a file that exceeds the published file limit or cannot fit in a transfer by
  itself. Include Secure Share overhead in the transfer size check. If settings are pending,
  missing or invalid, send the upload. Leave live file counts, aggregate transfer size and
  storage capacity to the API.
- Use HTTP status to decide whether to retry. For example, report a `413` rejection without
  retrying. A documented error code matching the status can refine the displayed message.
  Fall back to the status message. Never parse server text or infer limits from `Content-Length`
  or progress events.
- Keep Standard and Secure behavior consistent. Share status handling, feedback and retry logic.
  Test the same outcomes in both modes, including failures and cancellation, using HTTP responses.
- Preserve the local encryption, integrity checks and preview generation required by Secure Share.
  Keep these operations separate from server validation and document intentional differences.

## Answering questions

When the user asks a question, answer it and stop. This includes questions such as
“Can we mark files as expired?” Limit any investigation to read-only inspection needed to
answer the question. Wait for an explicit instruction to proceed before editing files,
running commands that change state, or carrying out the proposed action.

## TypeScript changes

Whenever you create or edit a `.ts`, `.tsx`, `.mts`, or `.cts` file, run the following steps before handing back the work. Include tests and declaration files. Run commands from the owning package directory.

### Before editing

- Read `package.json`, the applicable `.editorconfig` files, and the project's Prettier and lint configurations. Use the project's package manager, local tools, plugins, and ignore rules.
- Resolve EditorConfig settings per file. Honour nested overrides, test exceptions, and `unset` values. Follow applicable JetBrains `ij_typescript_*` settings for imports, quotes, semicolons, and braces when writing code.

### After editing

1. **Format the changed files.** Run `npm exec --no -- prettier --write` followed by the quoted paths of the TypeScript files you changed. Keep EditorConfig support enabled. Avoid repository-wide writes.
2. **Lint the project.** Run `npm run lint`. If the script is missing, run the configured local linter on the changed files, preserving project flags such as `--type-aware`. Fix issues introduced by your changes. Use `lint:fix` only if it can limit writes to the intended files.
3. **Verify EditorConfig.** Run the project's EditorConfig check script if available, or use a locally installed `editorconfig-checker`. If neither exists, run a local Node.js check against the changed files using their resolved rules. Check encoding, indentation, line endings, trailing whitespace, final newlines, and any active line-length limit. Review IDE-specific rules separately.
4. **Verify formatting.** Run `npm run format:check`. If the script is missing or excludes any changed TypeScript files, run `npm exec --no -- prettier --check` with those paths.

Repeat the checks after any fixes. Review the diff and preserve unrelated edits. Do not weaken rules, add suppressions, or change project settings to make checks pass.

In the final response, briefly report which checks passed, failed, or could not run. Identify any pre-existing failures or conflicting rules separately.

## Project conventions

- This is an Angular 22 application using TypeScript 6, RxJS, SCSS, Tailwind CSS 4, and Optimus UI.
- Use npm, as specified by `packageManager` in `package.json`, and keep `package-lock.json` consistent
  with intentional dependency changes.
- The application uses standalone components and `bootstrapApplication`.
- Unit tests use the Angular CLI unit-test builder with Vitest and jsdom.
- Keep related component files together: `<name>.ts`, `<name>.html`, `<name>.scss`, and `<name>.spec.ts`.
  Follow the existing naming convention, such as `app.ts`, and the `app` component selector prefix.

### Application structure

- Keep only `app.*` (shell, configuration, routes and tests), `theme.ts` and `page-seo.ts` directly
  under `src/app/`. Place other files in the folder of the feature that owns them.
- Keep shared file components and the file size pipe in `files/`, shared transfer components and
  helpers in `transfer/`, and browser settings in `environment/`. Keep HTTP clients in `api/`.
- Put dialogs opened by the app shell in `dialogs/`. About, Release Notes and Privacy Policy use
  `dialogs/information-dialog/` for their shared layout and controls. Keep feature-specific dialogs
  with their feature. Use `transfer/share-dialog/` for the upload Share button and the QR code
  and link controls in Share Files and Receive Files. Both transfer pages use
  `transfer/transfer-confirmation-dialog/` for confirmations.
- Use the `-dialog` suffix for every dialog's folder, file base name and selector. End the
  class name with `Dialog`. For example, `dialogs/privacy-policy-dialog/` contains
  `PrivacyPolicyDialog` (`app-privacy-policy-dialog`). The routed `PrivacyPolicy` page and the
  content shared by both views live in `privacy-policy/`.

Key locations:

- `src/main.ts`: application bootstrap.
- `src/app/app.config.ts`: application-wide providers.
- `src/app/app.routes.ts`: route definitions.
- `src/app/app.routes.server.ts` and `src/app/page-seo.ts`: prerendering and page metadata.
- `src/app/api/transfer-api.ts`: shared HTTP methods and injection token. `app.config.ts` provides
  `StandardApi` by default and `app.routes.ts` provides `SecureApi` on secure routes.
- `src/app/api/email-api.ts`: support requests in both sharing modes.
- `src/app/environment/environment-settings.ts`: optional public settings from the API, loaded
  once per browser app instance without blocking startup.
- `src/app/upload/upload-error.ts`: HTTP status mapping for upload feedback and retries.
- `src/app/transfer/transfer-expiry-signal.ts`: transfer access checks and per-file deadlines.
  Both upload endpoints return the saved file's listing entry. Read `expiresAt` directly from
  that response. Never call a download endpoint from the sender to look up file metadata,
  including after retries or if the response is incomplete. Only recipients fetch listings.
- `src/app/upload/sender-signal.ts` and `src/app/secure/secure-session-signal.ts`: sender credentials,
  manifest publication and the lifetime of each secure session.
- `src/app/secure/secure.worker.ts`: Secure Share worker. The [v2 format](README.md#secure-share-v2-format)
  and compatibility tests describe the current file format.
- `PRIVACY.md` and `CHANGES_STORE.md`: text bundled into the application at build time.
- `src/app/theme.ts`: Aura-derived theme with the fuchsia primary palette.
- `src/tailwind.css`: Tailwind and Optimus utilities, CSS layer order, and Tailwind configuration.
- `src/styles.scss`: global styles; use component SCSS files for component-specific styles.
- `public/`: static assets copied by the build.

## Commands

Run these commands from the repository root using the locally installed tooling.

| Task                          | Command                     |
| ----------------------------- | --------------------------- |
| Install locked dependencies   | `npm ci`                    |
| Run release checks and build  | `npm run check`             |
| Start the development server  | `npm start`                 |
| Build for production          | `npm run build`             |
| Watch a development build     | `npm run watch`             |
| Run unit tests once           | `npm test -- --watch=false` |
| Run configuration tests       | `npm run test:config`       |
| Run all lint checks           | `npm run lint`              |
| Lint TypeScript and templates | `npm run lint:app`          |
| Lint CSS and SCSS             | `npm run lint:styles`       |
| Apply supported lint fixes    | `npm run lint:fix`          |
| Format project files          | `npm run format`            |
| Check project formatting      | `npm run format:check`      |

The `check` script runs formatting checks, lint, configuration tests, unit tests and the production
build, including CSP validation. It stops at the first failure.

ESLint checks application and test TypeScript files, build scripts, the ESLint configuration,
external and inline Angular templates, template accessibility, and Tailwind class correctness.
Stylelint checks CSS and SCSS using recommended SCSS rules with support for Tailwind directives
and empty stylesheets. Generated output and caches are ignored. End-to-end test tooling is
currently unconfigured.

Use `npm run format` for an intentional project-wide formatting pass. For focused changes, pass
the changed file paths to `npm exec --no -- prettier --write`. In Windows PowerShell, use
`npm.cmd` when the PowerShell launcher is unavailable.

## Formatting

Use `.editorconfig` for shared editor settings, `.prettierrc` for formatting, `eslint.config.js`
for TypeScript/template lint rules, and `.stylelintrc.json` for stylesheet lint rules. Prettier
inherits indentation from `.editorconfig` and uses Angular CLI defaults.

- Use UTF-8, two spaces for indentation, LF line endings, and a final newline.
- Trim trailing whitespace in code. Preserve intentional trailing spaces in Markdown, where
  `.editorconfig` disables trimming and sets no maximum line length.
- Use semicolons in JavaScript and TypeScript, and single quotes for TypeScript strings.
- Put spaces inside TypeScript named-import braces and object-literal braces.
- Keep consecutive imports together without blank lines, including in tests and stylesheets.
- Keep module and component metadata fields together without blank lines. Apply the same rule
  between entries in their arrays and in application and route provider lists.
- Use trailing commas in multiline TypeScript constructs where supported by the syntax.
- Merge compatible imports from the same module. Sort named import members and import module names;
  preserve the execution order of side-effect imports.
- Always use braces for TypeScript `if`, `else`, `for`, `while`, and `do...while` bodies.
- Quote HTML attribute values and use Prettier's Angular parser when formatting templates.
  The project formatter preserves HTML and test spacing through `.prettierignore`. Check those
  files with ESLint and review their spacing and EditorConfig rules separately.
- Use Prettier's 100-character print-width target. It is a formatting target, not a hard line-length
  limit. Preserve existing Markdown prose wrapping and meaningful hard line breaks.
- The Prettier plugins sort imports, enforce braces, and apply block spacing to non-test TypeScript.
  Review import merging, ordering, braces, and the other JetBrains-specific `ij_*` settings
  separately, including in tests.
- Limit formatting changes to files and code relevant to the task.

## Styling

- Prefer Tailwind utilities directly in templates for layout, spacing, typography, colors,
  responsive styling, and interaction states. Put component host layout classes in `host` metadata.
  Reserve SCSS for styles that utilities do not cover; avoid recreating utility-only layouts with
  custom selectors or `@apply`.
- Keep Tailwind imports and CSS configuration in `src/tailwind.css`, processed by the PostCSS
  plugin configured in `.postcssrc.json`. Keep Sass variables, mixins, and custom styles in SCSS.
- Use complete Tailwind class names in templates or TypeScript instead of string concatenation.
  Component SCSS classes are supported; ESLint's Tailwind unknown-class check is disabled.
- Optimus UI uses the Aura-derived fuchsia preset in `src/app/theme.ts`, configured with
  `provideOptimus` in `src/app/app.config.ts`. Import standalone Optimus components only where used.
- Apply the 8px button radius only to filled and outlined buttons, including toolbar buttons
  whose labels hide on mobile. Keep hover, press and focus areas circular for icon-only inset
  controls and pill-shaped for inset controls with visible labels. Preserve Optimus rounded
  text buttons and use `rounded-full` on custom inset controls.
- Keep the app dark through the `app-dark` root HTML class. Optimus's `darkModeSelector` and
  Tailwind's `dark` variant use `.app-dark`; global styles provide dark initial-render fallbacks.
- Keep the CSS layer order `theme, base, optimus, components, utilities` aligned between the
  Tailwind entry and Optimus provider. Unlayered SCSS takes precedence over layered styles.
- Use Prettier for formatting; the Tailwind ESLint rules check correctness.

## UI consistency

- Follow the existing design system and visual conventions.
- Reference similar screens and components before implementing changes.
- Reuse existing components, styles, utilities, and design tokens.
- Maintain consistent colors, typography, spacing, sizing, alignment, borders, corner radii, shadows, and icons.
- Use 24px of inner padding (`p-6`) on **Secure Copy**, **Receive Files** and **Share Files**
  at every screen size. Align the top edges, headings, icons and QR codes. Keep 16px between
  the heading and the content. Let each card fit its content, including when receiving stops.
- Show field errors above the affected text input or textarea and form-wide errors above the
  first input. Keep errors before the action buttons in both reading order and visual order,
  including in dialogs without inputs. Preserve field descriptions, focus and keyboard access
  when errors appear or clear.
- Follow established layout, formatting, and interaction patterns.
- Use sentence case for all button labels. Keep **Secure Copy**, **Standard Copy** and
  **Private by Design** exactly as written. Preserve the existing casing of all footer and menu text.
  Match button names in accessible labels, tooltips and instructions.
- Preserve responsive behaviour, accessibility, and interactive states.
- Avoid hardcoded values, arbitrary styling, and unnecessary overrides.
- Do not introduce new visual conventions or redesign unrelated elements unless explicitly requested.
- Verify visual consistency and check for regressions before completing changes.

### Transfer controls

- Before changing a control, find the same action on the upload and download pages in both
  Standard and Secure modes. Reuse the existing component where possible. Match the label,
  icon, size, padding, spacing, colors, focus ring and disabled and loading states.
- Use the upload toolbar as the reference for transfer buttons. Use the theme's filled primary
  style with dark text and icons. Let the theme dim disabled actions. Keep the 8px gap between
  buttons. Below the shared `toolbar` breakpoint, use 42px square buttons, hide labels visually
  and preserve accessible names and descriptive titles. Hide decorative icons from screen readers.
- Use the folder icon (`pi pi-folder`) for **Choose files**, the refresh arrow for **Retry upload**
  and **Retry download**, and the three-node share icon for **Standard share** and **Secure share**.
  Keep retry labels singular and use the tooltip to identify the action being retried.
- Keep retry buttons on the inner edge of the left toolbar group. Show **Retry upload** after
  **Choose files** only while failed files remain. Keep Share on the upload toolbar only.
  On download put **Relock** first in Secure mode, then **Refresh** and **Retry download** when
  available. Keep the download actions on the right.
- Check affected states on desktop and mobile, including empty, active, failed and disabled
  states. Verify keyboard access, focus after closing dialogs, toolbar order and spacing.

## Components and templates

- Use standalone components. Angular 22 defaults to standalone components and OnPush change
  detection, so omit redundant `standalone: true` and explicit OnPush declarations.
- Keep components focused on one responsibility. Follow this project's separate HTML and SCSS file
  convention, with template and style paths relative to the component TypeScript file.
- Use `input()` and `output()` for component contracts, and `model()` when two-way binding is needed.
- Use built-in `@if`, `@for`, and `@switch` control flow. Give `@for` a stable tracking key.
- Keep templates simple; move complex transformations into TypeScript or computed signals.
- Use direct class and style bindings. Import only the directives and pipes a template needs.
- Define all Optimus UI pass-through settings (`[pt]`, `[ptOptions]` and nested component props
  such as `[uploadButtonProps]`) in the owning HTML template. Use inline object literals or a
  template-local `@let` for reuse. Keep state and decisions in TypeScript and bind their values
  directly, for example `[uploadButtonProps]="{ disabled: !upload.canRetry() }"`.
- Keep presentation data in the owning HTML template. Define menu models, footer link groups,
  static content, labels, icons, links, presentation classes and display options inline or with
  template-local `@let` declarations. Keep confirmation and validation copy in templates too.
  Do not build these lists in TypeScript fields, computed signals or mapping functions. Keep
  state, business decisions and reusable handlers in TypeScript and bind them in the template.
- Declare host bindings and listeners in the decorator's `host` metadata.
- Lazy-load feature routes when adding independently navigable features.
- Use semantic HTML, labeled controls, keyboard interaction, visible focus, and appropriate contrast
  and ARIA attributes. Check accessibility when changing interactive UI.
- Use `NgOptimizedImage` for suitable static images; inline base64 images are unsupported.

## State, services, and types

- Prefer signals for local state and `computed()` for derived values. Keep transformations pure and
  update state through `set()` or `update()` with new object or array values as needed.
- Use RxJS for asynchronous streams. Prefer the async pipe in templates; use `takeUntilDestroyed()`
  when a component or directive needs a manual subscription that outlives a single operation.
- Use `inject()` for dependency injection and keep services focused. Prefer Angular 22's `@Service`
  decorator for new application singleton services.
- Prefer Signal Forms for new forms. Preserve existing form implementations unless the task calls
  for migration; use Reactive Forms when Signal Forms do not fit the requirements.
- Prefer type inference where the type is clear. Use explicit types at meaningful boundaries and
  `unknown` with narrowing for uncertain values instead of `any`.
- Preserve compiler checks. Treat stronger typing as a coding practice; changes to compiler options
  should be part of the requested task.

## Testing and workflow

- Inspect the relevant code and current Git state before editing. Preserve existing staged,
  unstaged, and untracked user changes.
- Keep changes focused on the requested behavior and reuse existing dependencies and patterns.
- Add or update colocated `.spec.ts` tests for meaningful behavior changes, using Vitest and Angular
  TestBed where appropriate. Test observable behavior and relevant failure cases.
- For application changes, run the relevant tests during development, then
  `npm test -- --watch=false` and `npm run build` before handing off.
- Run `npm run lint` when changing TypeScript, templates, stylesheets, or lint configuration.
- Run `npm run test:config` when changing scripts, formatting rules, or build configuration.
- Run `npm run format:check` before handing off.
- For documentation-only changes, check the changed documents' formatting; application builds and
  tests are unnecessary.
- Check changed files against `.editorconfig` and review the final diff for unrelated edits or
  generated artifacts. Report what changed, what was verified, and any checks that could not run.

Reference: [Angular's official AI guidance](https://angular.dev/ai/develop-with-ai). Apply guidance that
matches the Angular version installed in this repository and the project conventions above.

## Documentation and handoff

- Keep the README introduction and navigation above the detailed sections. Preserve section anchors, examples and third-party notices. Keep policy dates and stable section IDs intact when reformatting.
- Check relative links, heading targets and the final diff. Keep policy wording and licensing terms intact during layout changes.
- Summarize the change, checks run, remaining risks and next step if work is unfinished. For a transfer change, identify the mode, direction and browser tested.

## Commit messages

- For uncommitted work, suggest one commit message.
- Describe the requested work separately from pre-existing changes.
- Review `git status --short --untracked-files=all`, `git diff --cached` and `git diff`.
  Inspect untracked files separately. Summarize the combined result and describe each change once.
- For similar changes across Snap Copy projects, follow the user's example or a recent matching
  commit in an authorized repository. Reuse the title, bullet wording, and order for shared changes.
- Adapt only the version and project-specific details.
- Start with a concise, descriptive title summarizing the overall changes.
- Separate the title from the bullet points with a blank line.
- Format supporting details as bullet points using `-`.
- Use concise, imperative language (Add, Fix, Update, Remove, Refactor).
- Use one bullet point per logical change.
- Group related changes together.
- Avoid unnecessary implementation details.
- Do not include conventional commit prefixes, emojis, trailing periods, or AI attribution.
- Provide the entire commit message in a single code block for easy copying.

### Version bump example

```text
Bump application version to 1.2.0

- Update package version and synchronize the lockfile
- Record the version change in the changelog
```

## Changelog and release notes

Maintain two changelog files in the project root.

- `CHANGES.md` — Complete GitHub release history without store restrictions.
- `CHANGES_STORE.md` — User-facing release notes for the in-app modal.

### During development

- Record pending changes under `## Unreleased` in `CHANGES.md`. If missing, create it with
  `# Changelog` and `## Unreleased`.
- Update `CHANGES_STORE.md` automatically for user-facing changes when the target version is known.
  If the next version is unclear, keep pending changes in `CHANGES.md` until it is confirmed.
- Consolidate related changes and avoid duplicate entries.
- Update existing entries when refining the same feature.
- Remove pending entries for reverted changes.
- Preserve unrelated entries and previously published release history.
- Keep version numbers consistent across both files.
- Never require a separate request to update either changelog.

### GitHub release notes (CHANGES.md)

- Maintain a comprehensive history without character limits.
- Include features, improvements, bug fixes, performance optimizations, security updates, breaking changes, dependency updates, and technical improvements.
- Include relevant architectural, infrastructure, and build changes.
- Document clean deployment and coordinated release steps.
- Use descriptive Markdown bullet points.
- Group changes under the following headings, omitting empty sections.
  - `### Added`
  - `### Improved`
  - `### Fixed`
  - `### Removed`
  - `### Security`
  - `### Breaking Changes`
  - `### Technical Changes`
- Format entries for direct use in GitHub Releases.

### In-app release notes (CHANGES_STORE.md)

- Start each release with `## Release VERSION`, for example `## Release 1.0.1`. Leave a blank line,
  then write a flat list of short bullets starting with a hyphen and a space.
- Use only version headings and bullets. Omit the file title, `Unreleased`, draft labels, dates,
  category headings, and store metadata.
- Treat 1.0.1 as the initial release. Describe what people can do in the app. For later versions,
  include only features, improvements, and fixes users will notice since the previous release.
- Write in plain language, with one idea per bullet. Leave out technical details, maintenance,
  tests, and promotional language.

### Store submissions

Apply these rules only when preparing a separate store submission. Keep the in-app notes intact.

- **Google Play**
  - Maximum 500 Unicode characters per language.
  - Include the appropriate Play Console locale tags on separate lines.
  - Avoid promotional language.

- **Chrome Web Store**
  - Provide a short version heading and concise bullet points.
  - Preserve the existing store listing description.

- **Microsoft Store**
  - Maximum 1,500 characters for the What's New section.
  - Leave the section blank for the first submission.

### When preparing a release

1. Verify the target version against the project's release configuration.
2. If unclear, report the discrepancy and leave entries under `## Unreleased` in `CHANGES.md`.
3. Compare changes against the last published version when available.
4. In `CHANGES.md`, move only this release's entries from `## Unreleased` to `## [VERSION] - Draft`.
5. Use `## Release VERSION` in `CHANGES_STORE.md` only for versions with user-facing changes.
6. Reuse existing version headings, keep releases newest first, and verify that the notes agree.
7. Check each store submission's character limit per version, including spaces and line breaks.
8. Once published, replace `Draft` with the release date (`YYYY-MM-DD`) only in `CHANGES.md`.

### Release restrictions

- Never invent changes, version numbers, or release dates.
- Never automatically increment version numbers.
- Never apply store restrictions to `CHANGES.md`.
- Never modify previously published release history unless explicitly requested.
- Follow [Git permissions](#git-permissions) for commits, pushes and releases.
