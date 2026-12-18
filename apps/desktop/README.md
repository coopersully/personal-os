# nohmi for macOS

The desktop app bundles the nohmi interface (the Expo web export with the Expo-native shell; signed releases still use the Vite build until the desktop cutover) with a resident Tauri/Rust process and a Swift companion. It supports macOS 14 or later. Windows still compiles, but the pet, WidgetKit extension, login registration and native wallpaper compositor are macOS features.

## Connection and daily use

Release builds start with the hosted API at `https://nohmi-api.coopersully.me`. Settings → Desktop presents hosted nohmi as the recommended default and keeps custom HTTPS API origins under Advanced server settings; HTTP is permitted only for loopback development. Direct upgrades recognize the discontinued hosted origin by its verified fingerprint and migrate the saved connection. Custom origins stay as configured. The same controls are available before sign-in and when the selected API is unavailable. Test connection checks the actual nohmi authentication response.

Requests use the selected origin through native HTTP. Session credentials stay in Keychain; redirects never forward them. Switching servers requires a fresh sign-in and clears the previous account's ambient data. Pet, widget and notification preferences are saved per installation, server and account. Login registration is an installation preference.

Closing the red window button hides the window and Dock icon. The menu-bar item remains available with Open nohmi, Quick access, Settings and Quit. Beside its icon it shows the Today needs-you count (nothing when clear, a dash when the briefing is stale), alongside Calendar’s countdown. A due ritual keeps its dot and first row. The briefing includes the verdict, up to five needs-you rows that open their records, the next event, the money line, the handled count, each source's last check and Open Today. The menu bar is not a lock-screen surface, so it shows titles from every workspace; finance rows and the money line appear only when Finances is among the widget workspaces, the same `financesVisible` gate the Finance widgets use. It refreshes with the resident loop, on wake and when nohmi comes forward. Finder/Dock reopening restores the existing window; Command-comma opens Settings. Quit and Command-Q exit. Release preferences enable Open at login; debug builds leave it off. The actual macOS registration/approval state appears in settings.

## Mac controls

With the macOS 26 SDK and Swift 6.2 or later, the main window on macOS 26 and
later uses AppKit Liquid Glass for navigation and controls. Command-F opens
Search nohmi across workspaces. Press / to search a supported page. Use the sidebar button to make
room or double-click the rail divider to switch to a compact workspace menu.
Choose **Show workspace rail** there to restore the rail. All workspaces share
the same chat position, size and visibility on this Mac.

Earlier systems retain the standard interface. A browser preview cannot show
the native material, menu tracking or window activation. Use the packaged app
for the [Mac walkthrough and acceptance checks](../../docs/engineering/mac-liquid-glass.md).

## Pet, widgets and notifications

Settings → Desktop pet controls the animated creature, color, position reset and visible workspaces. The pet follows macOS Reduce Motion, can be dragged between displays, and opens a native Today menu with completion, meeting joins and quick capture. Finance summaries are opt-in. Widget workspace selection is independent of the pet.

The WidgetKit extension contains Tasks & Reminders Today (small, medium, large) and Today at a Glance (medium, large). Today at a Glance is verdict-first: it reads the Today glance (`/v1/today/glance`, version 1) and shows the verdict line, the needs-you rows that fit, the next eligible Calendar commitment with its start time, and a coverage hint. The widget and tray use Calendar’s redacted answer. Private events appear as “Busy” and a missing answer leaves the event out. The widget timeline and menu timer expire the verdict fifteen minutes after generation. A failed refresh can reuse a previously published glance only for the same server, account and session, marked stale. Rows from workspaces not selected under Widgets are never stored for widgets; they still count toward the verdict. The host writes bounded, filtered App Group snapshots. Widgets show freshness and authentication states, update their date boundaries, and use identity-checked actions. Completing a widget item requires provisioned shared Keychain access. Native widgets appear in Edit Widgets only in a correctly signed, installed bundle containing the extension.

Settings → Notifications controls permission, due tasks/reminders, event lead time and calendars, mail accounts, sounds, private previews and quiet hours. The native process reconciles OS requests independently of the renderer and pet. It includes future incomplete reminders for a seven-day scheduling horizon, skips positively identified declined invitations, preserves eligible schedules offline, and validates notification actions against current identity and material state.

New mail uses durable API arrival IDs and per-device cursors. Initial imports, sent replies, drafts and replayed provider messages do not generate incoming-mail alerts. A persisted native outbox retries OS scheduling failures. Old mail is coalesced into a bounded account/day catch-up alert. The resident process refreshes around once per minute with jitter/backoff and on wake; actual arrival latency also depends on connector synchronization (currently approximately five minutes for stale mail accounts). Scheduled OS alerts can fire after Quit. Detecting new mail requires the app to remain running; this release does not use APNs.

## Active cards

Due opted-in tasks and reminders appear as independent 240 × 64 cards with live local time/countdowns. Drag anywhere, resize from invisible edges, and click a shared seam to lock a pair; Shift-click applies to the connected group. Locked pairs travel together. Shake a held card to gather the visible scene into a compact locked stack. Settings → Active cards includes this Mac’s interaction, return, sound/volume and Reduce Motion controls, alongside independent account-wide Task and Reminder creation defaults.

Right-click has eight commands with live native Shift group alternatives. Completion waits for each source acknowledgement. Snooze 15m persists locally before hiding the card and reschedules ordinary fallback. Group reset retains valid contacts, pair locks and docking, while screen/Dock occupancy checks reject unsafe layouts. Card state and pair intent remain account/server scoped.

Build a disposable production-controller sample preview without account data:

```sh
python3 apps/desktop/macos/scripts/preview-active-cards.py --build-only
# Open /tmp/nohmi-active-card-preview/nohmi Active Card Preview.app for native UI inspection.
python3 apps/desktop/macos/scripts/preview-active-cards.py --stop
pnpm exec tsx --tsconfig apps/web/tsconfig.json apps/web/scripts/generate-active-card-native-icons.ts
```

The sample preview logs fake ACK/navigation actions under `/tmp/nohmi-active-card-preview` and exits after 15 minutes. It never connects to the API or reads real account storage. Its state JSON supports geometry inspection; creating `fail-next` in that folder fails the next sample completion. Native audio comes from the shared Earshot renderer (`pnpm audio:render`) and icons come from the shared reicon registry. Missing audio remains silent.

## Pinterest wallpaper

Wallpaper settings and manual preview remain in Settings → Wallpaper. The resident process refreshes daily at 08:00 in the device's local time and catches up once after missed days. Success stamps and appearance fingerprints belong to the individual installation/server/account, so another Mac's application does not suppress this Mac's refresh.

The connector bounds board fetches to ten seconds and 4 MiB, refuses redirects and extracts only permitted Pinterest image origins. Desktop downloads use bounded concurrency, time/size limits and a 128 MiB cache with seven-day expiry. AppKit composes each display at its own physical size; jobs serialize, obsolete jobs cancel, and current display files survive partial OS failures. Preview, pin selection and random backdrops use the same device date. Live board extraction still depends on Pinterest's public page availability and structure.

## Development and checks

From the repository root:

```sh
pnpm env:start
# In another terminal:
pnpm --filter @personal-os/desktop dev
```

The checked-in lifecycle assigns this worktree one loopback origin and stores it in `.env.codex.local`; `pnpm env:status` reports it. In the desktop sign-in screen, open Server settings and save that origin as a custom server. `tauri dev` starts Expo's development server for the renderer on `http://localhost:5173` (`node scripts/expo-renderer.mjs dev`) while API calls use the selected native server. Add `--config src-tauri/tauri.vite.conf.json` to run the Vite renderer instead. Use `pnpm env:logs` and `pnpm env:stop` to manage the worktree runtime. Debug desktop connections otherwise retain the last selected server and default to Hosted nohmi on a fresh install.

```sh
pnpm verify
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
swift test --package-path apps/desktop/macos
bash apps/desktop/macos/scripts/build-widgets.sh
python3 -m unittest discover -s apps/desktop/macos/scripts -p 'test_*.py'
pnpm --filter @personal-os/desktop exec tauri build --debug --bundles app --ci
node apps/desktop/scripts/expo-renderer.mjs smoke
```

`pnpm verify` covers the shared web/API/domain/client product, coverage gates and desktop/mobile browser acceptance. The native checks separately compile Rust/Swift and the WidgetKit extension. CI runs these native checks on macOS and preserves Windows compilation.

## Renderer

`tauri.conf.json` builds the renderer with `node scripts/expo-renderer.mjs build`: the Expo web export in `apps/mobile/dist-desktop`, kept apart from the browser export. It is built with `EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL=1`, so the window opens in the Expo-native shell, and `PERSONAL_OS_EXPO_DESKTOP=1`, so it contains no browser service worker, registration script or install manifest. `.env` loading is off and no API origin is compiled in: the renderer's requests use the `desktop-bridge` transport, so they cross Tauri IPC (`desktop_request`), the native host selects the server and attaches the Keychain session, and account caches are scoped by the server the host selected. `node scripts/expo-renderer.mjs check` fails on a worker, a manifest, an inline script (the CSP allows only bundled scripts) or a missing bundle; `node scripts/expo-renderer.mjs smoke` also starts the export in headless Chromium (`pnpm exec playwright install chromium` first) with a stand-in native host and fails unless the signed-out window renders sign-in without page or console errors; `node --test apps/desktop/scripts/*.test.mjs` guards the configuration.

The shell speaks the title bar contract from the Liquid Glass work: it posts which panes exist and are open through the `nohmiGlass` handler, and runs the `nohmi-command` events for the rail, sidebar, agent chat, Find, Go (Command-1 to 5) and File (new task, reminder, event and, where Mail can send, a message). Workspace Automations stays disabled until the shell owns it. Server settings appear on the sign-in and reconnect screens, a blocking update holds the window at startup, and Quick access and the ritual card load the web overlays directly. Desktop Settings pages still render through the web host. See [Mac Liquid Glass](../../docs/engineering/mac-liquid-glass.md#expo-renderer-noh-300) for the hands-on checks.

`src-tauri/tauri.vite.conf.json` restores the Vite renderer (`apps/web/dist`). Signed macOS releases (`release.yml`, through `PERSONAL_OS_TAURI_CONFIG` in `macos/scripts/release.sh`) and Windows use it until the desktop cutover is approved.

`pnpm --filter @personal-os/desktop build:expo-demo` packages the same renderer as an unsigned debug app with a separate bundle identifier (`app.personal-os.desktop.expo-demo`) and deep-link scheme (`personal-os-demo`), so it never shares a native profile with an installed release. It needs a local API on the worktree's `LOCAL_WEB_PORT`, which seeds the debug host's first-run server.

## Signed releases

`pnpm --filter @personal-os/desktop bundle:dmg` runs `macos/scripts/release.sh`. Release CI supplies:

- `APPLE_CERTIFICATE` (base64 Developer ID Application certificate), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`.
- `APPLE_ID`, `APPLE_PASSWORD` (app-specific notarization credential), `APPLE_TEAM_ID`.
- `PERSONAL_OS_HOST_PROFILE_BASE64` and `PERSONAL_OS_WIDGET_PROFILE_BASE64`: matching distribution profiles for `app.personal-os.desktop` and `app.personal-os.desktop.widgets`.
- `PERSONAL_OS_KEYCHAIN_ACCESS_GROUP`: the exact provisioned shared group, typically `TEAMID.app.personal-os.desktop`.
- Both profiles must authorize `group.app.personal-os.desktop` (or an explicitly configured `PERSONAL_OS_APP_GROUP`).

The script imports the certificate into a temporary keychain, builds an initial app bundle, builds/signs the extension, embeds both profiles and the extension, validates profile expiry/identity/group permissions, signs the outer app, notarizes/staples the app, then creates/signs/notarizes/staples the DMG. It preserves host entitlements and rejects debug profiles. It never modifies an already notarized bundle.

Distribution requires final installed acceptance: notifications/permission settings, login and wake, widget gallery discovery and completion after Quit, logout clearing, meeting links, and mixed-display/Spaces wallpaper behavior. Successful compilation is not evidence that Apple provisioning or a hosted service is healthy.

## Validation record (2026-09-08)

`pnpm verify` passed: 1,852 tests in 198 files, 24 desktop/mobile E2E cases, and all coverage gates (96.79% statements/lines, 94.03% branches, 95.87% functions). Separate native verification passed 23 Rust tests, 29 Swift tests, four provisioning-script tests, WidgetKit extension compilation and the packaged debug app build.

Local packaged-app checks exercised native sign-in/sign-out, Keychain session restoration across Quit, Today tasks/reminders, Command-comma, settings rendering, server switching, pet enable/disable, close-to-background, pet quick access, task completion, quick capture and explicit Quit. Session transitions reset mounted query observers without reloading the packaged webview. Native notification permission was requested and macOS returned `UNErrorDomain` code 1 for this local build; real delivery has not been accepted. No valid Apple signing identity was available, so signed widget installation and login-item registration remain external acceptance requirements. Hosted readiness and the app's production API request returned HTTP 503, preventing production sign-in verification. Live provider OAuth, Pinterest application across physical displays/Spaces, and signed installed acceptance remain to be exercised. No production deployment or release publication was performed.

Framework references: [Apple UserNotifications](https://developer.apple.com/documentation/usernotifications), [SMAppService](https://developer.apple.com/documentation/servicemanagement/smappservice), [WidgetKit](https://developer.apple.com/documentation/widgetkit), [Tauri macOS bundles](https://v2.tauri.app/distribute/macos-application-bundle/).

## Morning and evening rituals

Settings → Rituals offers optional morning (06:00) and evening (21:00) checklists in an explicit account time zone. The Morning and Evening tabs autosave schedules and draggable steps supporting checkboxes, short entries, times, dates, numbers, and multiple choice. The **This Mac** card controls local delivery and opens a preview in the opened card window, including saved answers for today when available. Preview edits do not change account history. While a ritual is due, the menu bar item shows a dot and the ritual's title as the first row of its menu; choosing the row opens the checklist. The Mac must be running nohmi; waking or relaunching catches up to the current due ritual without stacking missed days.

A due ritual shows as a card at the top of Today. With **Show due rituals on the desktop** turned on (Settings → Desktop App → Background activity; off by default), it also rests as a small floating card in the lower-right corner of the primary display. That card never covers a display, blocks input or takes focus, and it never opens by itself: clicking it grows its window into the centered checklist, and Minimize returns it to the card. Skip is one tap with no dialog and records only this occurrence; there is no snooze, hold or skip-count warning, and no Undo because the ritual API has no un-skip. Valid entries save automatically. The Complete button becomes available only when every step has a valid response; completion is explicit. The History and data tab includes responses and escape events, with export and deletion controls.

Live and history snapshots retain the latest answer for each step so repeated autosaves do not grow the desktop cache. The account keeps the correction ledger, and data exports include those earlier responses.

If a session expires with pending edits, the signed-out connection screen retains export and discard controls. Recovery identity does not restore authentication. Malformed server responses cannot acknowledge queued edits or be interpreted as account-data deletion.

Offline responses enter a Keychain-backed encrypted outbox before dismissal. Up to seven days of server-resolved scheduling are cached. Delivery failures show a redacted stage and retry time in Settings. Conflicting late writes remain visible under local recovery in settings and can be exported or explicitly discarded; they cannot reopen a terminal ritual. Sign-out requires pending changes to sync or be discarded. Account deletion removes the matching local evidence on authenticated reconciliation.

The implementation requires the matching ritual API/migration. Unsupported servers display an unavailable message. Installed-app, multi-display, Spaces and VoiceOver acceptance remains a separate release gate; compilation alone does not establish those results.

### Distribution and updates

See [release operations](../../docs/releasing.md) for the complete signing and
publication contract. Official Mac releases use the production API and a fixed
GitHub update feed. A startup gate checks and verifies newer releases before
interactive work starts; Open now keeps the current app running. Settings →
Desktop app and `/downloads` expose installed/latest version and release notes.
Development and unsigned/unconfigured builds do not automatically update.
The updater archive includes the final notarized host and widget extension;
never package the initial pre-extension Tauri app as an update.
