# Mac Liquid Glass and desktop UX audit

The [Mac follow-up checklist](../issues/pr-562-mac-liquid-glass.md) tracks this
work in Markdown by explicit request. The target
is the Tauri main window on macOS 26 and later. It was built against the Vite renderer; every
Mac build now loads the Expo web export with the Expo-native shell (see "Expo renderer" below).
The audit uses the local full
demo account in the packaged app. No personal mailbox or hosted account is needed.

The web pages' own glass styling (`glass.css` and the floating filter bubbles) was removed on
December 26, 2026: no page used it once the Expo shell drew the window. Notes on it below are history.

## Current Mac controls

The mobile alignment pass supersedes the original toolbar placement and
account menu in the walkthrough below. The current
[workspace switching contract](../design/pages/workspace-switching.md)
covers both rail states.

- Use the window title bar to hide or show the workspace rail, the current
  sidebar when present and agent chat. These commands also appear in View.
  Drag across plain rail icons and release to switch. Check native pointer
  feedback, keyboard focus and the selected workspace highlight.
- In Go, use Command-1 through Command-5 for Today, Calendar, Tasks, Mail
  and Finances. Use Search nohmi beside chat, Edit or Command-F.
  Check that the modal opens on All, scope it to the current workspace,
  and reopen on All. Compare the search pills on Tasks, Mail, Accounts
  and Transactions. Clear structured transaction filters and check that
  the typed search remains. Clear the field to restore the broader view.
- Check the full-height sidebar with both rail states. With chat docked,
  choose Planning in Accounts using the keyboard. Confirm focus follows
  the filled filter to the front. Scroll to the last filter and use
  Sort without scrolling back. Clear the filter and confirm its outline.
- Use a local fixture to complete a task in Today and Tasks. Check the
  glint crosses the row before surrounding rows close the gap. Repeat
  with reduced motion and a rejected write. Keep the row on rejection.
  Compare the wooden agent portrait before and after floating chat.
- Check that the Mac title bar hides the app name and each desktop page
  shows its own title without a breadcrumb trail. Compare To Do List in
  Tasks with Conversations in Mail and My Finances in Overview.
  Press / in each searchable view. Type a query, press Escape and
  verify the search icon regains focus with reduced motion on and off.
  In Calendar, try “tomorrow”. In Today, use Shift-Enter to combine
  two priorities. Verify that the date still reads Today.
  Collapse each contextual sidebar, including Settings.
  Check full keyboard labels and that icons stay centered as counts change.
  In Tasks, filter All by reminders. Change between Today and Upcoming
  and verify both selected priorities survive.
  File offers task, event and reminder editors and a message draft
  where Mail exposes Compose. Opening an editor never submits anything.
  The [Apple toolbar guidance](https://developer.apple.com/design/human-interface-guidelines/toolbars)
  informs the leading and trailing groups and their menu equivalents.
- Open the avatar at the bottom. Check that the identity is plain text.
  Try Agent Chat, Settings, the named workspace settings and Agent Settings.
  Check that the directory exposes connected agents, setup, reviews, access
  and review policy. Dismiss the menu without logging out.
  Minimize the rail and check the avatar in the trailing toolbar. The compact
  picker at the leading edge uses a native pop-up and the mobile icon set.
- Switch away and return, including after hiding the window. Without
  another click, compare the title bar, visible rows and actions to the
  active workspace. Check a draft and a partially scrolled transcript.
- Check Coordinator in general chat and the channel title in Mail and
  Finances. Use the single title bar toggle to hide and restore chat.
  Drag chat fully right and use the trailing window button to restore it.
  Check that picture-in-picture clears visible bottom controls and returns
  to its normal inset where none share the corner.
  Check draft preservation with local fixtures. Creation in Calendar, Tasks and Mail
  floats at the lower right of the workspace as the chat edge moves.
- The profile and shared web menus use translucent WebKit surfaces, with
  opaque alternatives for contrast and reduced transparency. The workspace
  menu, compact picker and creation controls use AppKit. Only workspace
  identifiers, public control labels, availability flags, geometry and appearance are needed for
  native drawing. Account names and email addresses stay in WebKit.

## Original audit priorities

1. **Keep actions reachable.** Remove the overhang on Calendar, give narrow Mail
   one readable pane, make disabled compose actions conditional and give each
   editor button one accessible target.
2. **Keep the person oriented.** Separate titles, search and toolbar actions.
   Make the sidebar control and account menu discoverable. Preserve focus and
   unsent text across reversible actions.
3. **Improve the first window.** Shorten Today’s default preview, keep related
   financial values on one line when they fit, and give conversation and
   preferences their own space.

## Walkthrough and implementation plan

The baseline is the first Mac glass build at 1100 × 800 points in dark appearance.
The numbers below match the sequences in the local screenshot report. The primary
test is whether someone can reach the next task, read it, and act without fighting
another pane. Retain the fixed workspace order, accessible labels, predictable
selection, workspace-owned content, and reversible dismissal.

| Step | Observed friction | Change and acceptance check |
| --- | --- | --- |
| 01 · Today | The same decision appeared twice. A long empty timeline pushed the next cards below the fold. | Start the side conversation with a decision count. Start the schedule with its preview, with the complete day one click away. Keep the full decision and its choices in the main pane. |
| 02 · Tasks | Three columns squeezed the inbox. Breadcrumbs touched the glass edge. The sidebar resize target was hard to find. | Give the heading open space, separate toolbar groups, and provide a visible sidebar toggle with keyboard access. Keep 48-point workspace targets and the same selection after resizing. |
| 03 · Search | An empty capsule gave no scope. The results were wider than the search field. | Show scope in the field, support Command-F, and align results with the field. Verify a query and Escape focus return. |
| 04 · Task editor | Inactive glass could leave white Save text on a pale fill. The native title also appeared in the accessibility tree. | Use system control rendering for glass actions, keep one accessible control and verify Cancel dismisses without edits. |
| 05 · Calendar | Chat consumed 320 points while overlapping events crowded one day. | Make the week the default focus with chat one click away. Move date and creation controls above the grid, clear of Saturday events. |
| 06 · Mail | At the default width the message list and reader shared about 460 points. | Let Mail start wide. When space runs short, show one pane at a time with Back, preserving the saved split preference. |
| 07 · Compose | The unavailable account state showed unusable save and send actions. | Keep the reason and Manage accounts prominent and omit unusable actions when starting without a sender. Preserve draft recovery and close. |
| 08 · Finances | Three related values wrapped onto two rows with a spare cell. | Fit the three metrics to their actual container and keep qualifiers and exact values. |
| 09 · Messages | The decision frame crowded the reply field. The composer stopped well above the bottom of the window. | Separate the decision from the composer, keep the active choice visible when linked, and test a multiline unsent draft. |
| 10 · Desktop settings | Empty chat and an unrelated decision squeezed the preferences. | Give settings room by default and keep search and chat available. Verify navigation without changing system preferences. |
| 11 · Account | A bare initial had no visible affordance. | Make the initial read as an account button, label it on hover and focus, and verify native menu navigation and dismissal. |

## Research behind the changes

- [Apple, Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/) and
  [Build an AppKit app with the new design](https://developer.apple.com/videos/play/wwdc2025/310/)
  distinguish controls from content and discourage stacking glass. Use separate groups for
  related actions and discovery. Leave titles, lists and cards on the canvas.
- [Things Quick Find](https://culturedcode.com/things/support/articles/2803584/)
  makes keyboard search and navigation available together. Reuse the workspace finder
  and preserve the existing reminder shortcut.
- [Apple Mail viewing preferences](https://support.apple.com/guide/mail/cpmlprefview/mac)
  distinguish list previews from the reader. Keep both readable without persisting a
  layout change just because someone opened chat.
- [Calendar on Mac](https://support.apple.com/guide/calendar/icl28064/mac) offers
  adjustable timeline density. Preserve the full spatial week in Calendar and use
  an expandable summary for the shorter question on Today.
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/) informs the keyboard, unobscured focus,
  label and text contrast checks. Screenshots alone cannot establish conformance.

## What changed in the packaged app

The comparison used the full local demo fixture on macOS 27.2.1. Each frame is
a 2200 × 1600 capture of the Mac window. The companion offline walkthrough holds
11 baseline and 11 refined views plus 11 detail views. The before images are the
first glass implementation on this branch. They do not represent a release.
All data is synthetic. Screenshots stay local.

| Steps | Evidence from the same window size |
| --- | --- |
| 01 | Four card headings fit instead of two. The count stayed at ten events when expanding and collapsing. The demo side pane kept the four-decision count. |
| 02–03 | The Tasks sidebar contracted from 256 to 209 points. The three inbox titles fit on one line each. Collapsing to icons and reopening kept the inbox. Command-F found the renters renewal. Escape returned focus to Search Tasks. |
| 04 | The Mac accessibility tree initially repeated Save changes and Cancel. Hiding the decorative AppKit controls from accessibility left one of each. Cancel restored focus to the opener. With the app in Light and macOS dark, the secondary action now uses dark text. The fixture was returned to System. |
| 05 | Calendar reclaimed 320 points from the initially closed chat. The first pass still covered the final column with the floating group. New event now opens from the toolbar and Escape returns focus there. Minimizing the rail leaves the title clear of the switcher. |
| 06–07 | The list and reader share 826 points at launch, up from 459. Below 641 px only the list or the reader is visible. Opening chat, reading the reservation, going Back and hiding chat briefly left the list at 43.75% during development. Repeating this sequence on the corrected build restored 34% immediately, including on entry from Settings. Compose focused Manage accounts and returned to Compose on close. |
| 08 | The three values fit in one row. Exact amounts, pending and share qualifiers remained accessible. All six upcoming entries and the start of the plan fit in the window. |
| 09 | The decision and reply field could be used separately. Two unsent lines survived a Tasks → Calendar → Tasks round trip. Clearing them disabled Send. No decisions were made or messages sent. |
| 10–11 | Settings retained its longer sidebar labels. Command-F focused Search settings. Native account menu selection opened Profile and Security. Escape preserved the route. The compact menu switched Mail to Calendar and Show workspace rail returned focus to Calendar. |

## Native boundary and fallback

- Only the main Mac webview installs the handler. A Swift 6.2 compiler, a
  macOS 26 SDK or later and an available AppKit implementation enable the layer.
  Earlier systems, the browser and other shells keep the shared controls.
- WebKit retains the actual focus, input, buttons and route actions. AppKit
  paints material behind the content and system buttons above it. Those buttons
  ignore hit testing and accessibility. Until the matching frame is acknowledged,
  web labels stay visible. Invalid geometry clears prior decoration. Disabled,
  obscured, destructive and keyboard-focused actions use the shared rendering.
- The handler accepts only the main frame from the bundled origin. Debug builds
  also allow the local development server on port 5173. Measurements use viewport
  points adjusted for zoom.
  Upper bounds are 32 surfaces and 16 KiB of surface data. Only short action
  labels, workspace IDs, menu choices, appearance and geometry cross this bridge. No draft
  text, credential, new permission or network destination is required.
- Navigation occurs only after a valid choice while the trigger is still
  connected and available. A dismissed menu leaves the current page in place. A failed
  menu request reports an error through Sonner. Existing editors, account
  checks and confirmation paths own any later mutation.
- Chat defaults are per device for Calendar, Mail and Settings. Tasks and
  Today share the general conversation. The demo decision preview starts
  collapsed only in the embedded Mac conversation. Preserving a draft across
  a hidden pane does not persist it to disk or move it between chat owners.
- The reader uses the current Mail pane width. Reapplying its saved proportions
  after expansion is a programmatic change. Only an actual resize by the user
  updates the preference.

## Expo renderer (NOH-300)

`tauri.conf.json` packages the Expo web export (`apps/mobile/dist-desktop`) built by
`apps/desktop/scripts/expo-renderer.mjs` with `PERSONAL_OS_EXPO_DESKTOP=1`;
the Expo-native shell is the default. `tauri dev` starts Expo's development server on port 5173, the
debug origin `GlassOrigin` already accepts. Signed releases (`release.yml`) use the same
renderer.

The bridge contract is unchanged. The shell frame (`apps/mobile/src/features/shell/shell-frame.tsx`
with `mac-window.ts`) posts `{ controls }` to `nohmiGlass` (rail, sidebar, chat, Find, Compose and
their open state; Automations stays unavailable), republishes on `nohmi-glass-ready`, focus,
`pageshow`, `nohmi-window-visible` and after `nohmi-command-failed`, and cancels a
`nohmi-command` event only when it ran the command. While AppKit accepts the controls the document
carries `mac-titlebar`. A page the web host draws (an I-3 fallback such as Settings → Desktop App)
withdraws the frame's controls so the web page shows its own.

The Expo shell also covers what the Vite renderer did for the Mac app:

- **Requests and session.** `desktop-host.ts` sends every request through `desktop_request`; the
  native host selects the server and attaches the Keychain session. `desktop-settings-changed`
  and `desktop-session-invalidated` re-read the account.
- **Server settings.** The sign-in and reconnect screens show the web host's connection-only
  Server settings (`DesktopServerSettings`), as the Vite sign-in did.
- **Startup updates.** The shell waits behind the web `DesktopStartupGate`
  (`DesktopStartupHold`) while an update blocks startup.
- **Quick access and rituals.** `index.html#pet` and `index.html#ritual` render the web overlays
  directly (`desktopOverlayWindow`), outside the shell's frame and session gates.
- **Quick actions and deep links.** `nohmi://open`, tray, widget and notification actions arrive
  through `desktop_take_action`; the shell frame runs them on Expo routes and the web host on its
  pages.
- **External pages.** Every outside link (mail, chat, events, call links, directions, provider
  sign-in, policy pages) opens in the system browser through the opener plugin
  (`plugin:opener|open_url`), because the webview cannot open windows. `openLinksInSystemBrowser`
  points `Linking.openURL` there; the capability allows web and email addresses.
- **No service worker.** The desktop export contains no worker, registration script or install
  manifest, and no inline script (the release CSP allows only `script-src 'self'`);
  `node apps/desktop/scripts/expo-renderer.mjs check` fails otherwise, and `smoke` starts the
  export in headless Chromium and requires the signed-out sign-in with Server settings.

Hands-on checks still needed in the packaged app: the glass title bar buttons and View, Go and File
menus against the Expo frame; Quick access and the ritual card; Server settings before sign-in and
in recovery, including switching servers; a blocking update at startup; Google authorization from
setup; policy links; and `nohmi://open` with the app hidden.

## Follow-up checks

The original captures describe the first published draft. They exposed three
additional cases worth exercising in the packaged window.

- **Week view.** Keep the five overlapping appointments in equal lanes. Hover
  or focus one to see its title and time, press Escape to dismiss the preview,
  then open it with Return. On the first keyboard walkthrough, dismissing
  details left focus on the document. After the fix, Escape returned to
  the event and Tab continued to the next event twice in succession.
  Read-only hold feedback takes priority. A very
  crowded week can require horizontal scrolling to preserve target width.
- **Mail.** With chat open, press Return on a conversation. The first draft
  dropped focus to the document. Check that Back receives focus and returns
  to that row. With both panes visible, opening the row keeps focus there.
- **Sidebar.** Hide the rail and use the second title bar button to
  collapse and restore the sidebar. Try Control-Command-S and View as well.
  Without native controls, collapse it from the header. Focus must move
  to the persistent separator so ArrowRight can restore the sidebar.

During rapid resizing the same geometry can recur before a reply arrives.
Compare native acknowledgements by request identity. Only a matching success
can cover the current button. A rejection leaves the web label visible and
allows the next layout change to retry. A menu error must not clear unrelated
native controls. The operating system owns the menu lifetime. Decorations have
no durable effect and depend on no network request.

## Original verification and limits

| Check | Observed result |
| --- | --- |
| `pnpm lint` and `pnpm --filter @personal-os/web typecheck` | Passed. Repository lint reports warnings. |
| `pnpm exec vitest run --maxWorkers=2` with the 17 affected app, calendar, Mail, discovery, chat and Today suites | 409 passed, including focus return, stale native responses, fallback, draft and resize cases. |
| `swift test --package-path apps/desktop/macos` | 171 passed, including viewport scaling and invalid frame checks. |
| `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --lib` and `pnpm test:desktop-release` | 93 Rust and 27 desktop release tests passed. |
| Rust formatting, strict Swift formatting on the new files and `git diff --check` | Passed. |
| Debug Tauri app bundle with production frontend assets and an isolated application identifier | Built and exercised with a worktree-owned local server. The 11-step comparison above is the visual check. |

This draft has no Linear link by request. The Work map merge check requires a
real project task. Full candidate verification and independent acceptance remain
merge steps. A local debug build cannot prove signed-release behavior or older
macOS compatibility. Check system contrast preferences, a full VoiceOver pass
and the signed app at release. AppKit appearance, WebKit transparency and
geometry during continuous resizing are the main platform risks. The original
build needed selection for full titles in a crowded week. The follow-up
adds the title and time preview described above. The demo
has no live sender, so compose recovery and mocked transport tests are the
mail evidence. No provider delivery was attempted.
