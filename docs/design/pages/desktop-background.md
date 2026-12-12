# Desktop background setup

## Current source status

[PR #218 — Improve desktop background setup and pet quick access](https://github.com/coopersully/personal-os/pull/218)
merged on October 11, 2026 at `6c6c4ab936ecc19e43956f6cbf6518f3235a683a`.
The source includes shared setup/readiness guidance, the single-window pet/card scene,
cursor-selected anchors, pinning/resizing, configurable idle sleep, and optional closed-card shoo.
Shoo defaults to disabled with Medium sensitivity; it does not move an open card. Quick access
includes independent task/reminder windows and optional ritual cards; Finance's Next 30 days
remains unavailable without scheduled-outflow evidence.

[PR #244 — Refine desktop pet interactions and quick-access cards](https://github.com/coopersully/personal-os/pull/244)
merged on October 12 at `c6847a9e3bbbb7bd9687488b8f30a8cf2ed94e18`. Its click threshold,
outside-click dismissal, shared card components and section navigation are part of current source;
the [dated refinement contract](#quick-access-click-and-card-refinements-2026-10-12) describes them.

The dated design and worktree checkpoints below preserve how these requirements evolved. Their
earlier “not implemented” or draft status does not describe the merged source. Implementation
owners are the native scene and gesture modules under `apps/desktop/macos`,
`apps/desktop/src-tauri/src/pet_content.rs`, and `apps/web/src/features/desktop/pet-overlay.tsx`.
Source implementation and automated tests do not establish signed-release startup, actual OS
notification presentation, smooth pointer behavior, cross-application click-through, or every
Dock/display/Spaces configuration. Retain the native acceptance gaps recorded below.


**Required: Sonner for all settings errors and discrete action feedback.** Pending, success,
and failure messages for notification tests, connection tests, refreshes, permissions, and
native actions must never appear as inline paragraphs, status rows, Alerts, banners, or cards.
Use one loading toast updated to the confirmed outcome; put recovery guidance in its description.
Do not replay cached results on page load. Background autosave success stays silent. Actual
permission/configuration state and field correction/retry controls may remain inline, but never
replace a Sonner error. Tests must assert Sonner and no inline action-result message.
See [the canonical feedback rule](../feedback.md).

The job is to keep enabled desktop features available without the main window open.
Desktop and Pet settings show a shared **Keep nohmi active** readiness overview. Its
**Review checks** dialog separates login startup, notification alerts, pet enablement,
and the morning routine. Routine settings link back to this setup.
The overview requires native login-status support and is not shown by the Windows fallback.
Desktop preferences save on change; setup navigation waits only while their write is pending.
Routine navigation is disabled while routine edits remain unsaved; the current
section has no redundant setup link. Returned native registration errors remain failed actions
even when the bridge request itself succeeds.

Use actual macOS login status, not the requested preference, as evidence of startup
approval. Pending approval offers **Open Login Items** with the next instruction;
missing installation and unavailable status stay explicit. Enabling startup saves only
that preference and preserves unrelated settings. Native preference writes are serialized with
startup registration. Global Notifications contains device-local active-card pause, OS permissions, master enablement,
sound, previews, and quiet hours; workspace links open and focus the owning notification card. Notification readiness
requires both the nohmi setting and OS alert permission. The notification page offers
permission, system settings, and a test alert; permission is not proof of delivery.

Morning readiness requires an enabled morning definition, automatic presentation on
this Mac, and no reported recovery, storage, or delivery failure. Failed reads suppress
completion percentages. The pet check describes its saved enablement, not observed pixels.
Settings refresh every three seconds while visible and on focus; local routine health
refreshes every ten seconds. Refreshed evidence never replaces an edited preference draft.

Closing the window leaves the existing process active. Quit stops the pet, routines,
and new notification checks; previously scheduled OS alerts may still fire. Explain
sleep/wake catch-up without promising execution while asleep or powering on the Mac.

## Native boundary and evidence

- Owner: the desktop Swift bridge uses ServiceManagement to open Login Items. The Rust
  native-action allowlist exposes only that named operation. OS user approval remains
  authoritative; this action cannot grant it.
- Transport: in-process Tauri/Rust/Swift dispatch on the macOS main thread; no new network,
  entitlement, launch agent, helper process, or dependency. Existing API reads supply the
  authenticated morning definition and existing local storage supplies delivery health.
- Commit and recovery: saving launch-at-login uses the existing atomic preference write
  and registration path. Opening System Settings has no durable commit and can be repeated.
  A settings-open result means navigation was requested, not that approval was granted.
- Failure and time: OS status is polled only while the settings surface is visible, with
  a focus refresh on return. API/native read failures remain unavailable and preserve
  drafts. Registration errors are reported separately from actual approval.
- Verification: component tests cover pending approval, preference isolation, focus
  refresh, paused routines, missing evidence, and failures. Swift compilation and native
  tests check bridge compatibility. A signed installed build still needs manual checks
  for OS approval, login relaunch, notification delivery, close-window pet/routine behavior,
  sleep/wake, and explicit Quit. Mocked readiness cannot establish those OS behaviors.

## Desktop settings composition

Desktop pet is a peer Settings destination, never hidden beneath Desktop app. Its primary
controls come before background diagnostics. Desktop app separates Updates, Background activity (including startup),
Widgets, and Server connection using the shared settings cards and content-width bento.
The installed app does not repeat its download promotion above its preferences.

Optional ritual setup never appears in the shared application layout. People find and configure
rituals in Settings → Rituals. Its local delivery group uses the short **Background settings**
action, with unsaved-change guidance in wrapping text rather than a long button label.

Login presents a quiet **Server settings** trigger. Hosted/custom selection, testing, and saving
live in its labelled, scrollable dialog; custom-server use does not automatically expose the
editor on login. Keep the active server, drafts, failure recovery, and account-switch behavior
intact. Native recovery evidence remains available inside this dialog.

Buttons and form fields must fit their owning cards/dialogs at 390px and desktop widths. Use
wrapping action groups and existing responsive settings containers, not overflow clipping.

## Wallpaper rendering boundary

The API resolves submitted public Pinterest boards before persisting them, using the bounded
10-second, 4 MiB connector fetch. Board identity and its matching feed must be present; generic
page imagery, login/discovery pages, missing/private boards, and malformed responses fail closed.
Existing HTTPS Pinterest origin restrictions remain; no additional credentials or hosts are used.

The macOS preview command shares the download, decode, layout, backdrop, and composition pipeline
with application. It returns a reduced PNG for the primary display without changing any desktop,
removes temporary output, and caches only successfully decoded sources. Account/server changes
cancel both paths; preference revisions also guard application. A separate preview generation
cancels superseded queued work and active downloads without coupling preview drafts to persistence.
The UI disables Refresh while saving/rendering or after a failed save. Failed setting patches remain
in the draft and merge into the next save; overlapping acknowledgements preserve newer edits.
Preview pin selection advances at local midnight, using the planning date in its query identity.
All displays are prepared before application; existing partial-application errors remain explicit.

Provider markup can change and a public board can become unavailable after validation. These
remain actionable errors, never substitutes. Automated layout tests establish proportional geometry,
source repetition and frame coverage; native visual QA must additionally inspect real board imagery.

Local macOS smoke (2026-10-07): the development app resolved the saved public board, downloaded
and decoded its real images, displayed a native PNG preview, and applied the matching collage to
both connected displays (3840 × 2160 and 3024 × 1964). The primary-display output matched the
preview composition. A separate live missing-board request was rejected; service tests verify
rejection occurs before any preference write. This is local evidence, not a production-provider
availability guarantee.

### Notification permission and sound

Request notification alerts, sounds, and badges through UserNotifications. While macOS is
answering, show a pending state and disable duplicate requests and test delivery. Permission
is not granted merely because the request was accepted. Refresh the OS state after the
callback and when returning to the app. A prior denial opens Notifications in System Settings;
macOS cannot display the initial authorization prompt again. Authorized users can still have
banners or sounds disabled, and Focus can suppress presentation.

Launch at login uses SMAppService registration. If it returns `requiresApproval`, open Login
Items for user approval and continue showing the actual registration state. Closing a window
is distinct from quitting the process. Accessibility is optional and used only to measure Dock geometry for pet placement.
Wallpaper does not require Accessibility, and neither feature requires Screen Recording; do not
request unrelated permissions.

Every notification type uses Sound CN’s CC0 Kenney soft click when sound is enabled. The
bundled PCM WAV is installed atomically in the user’s Library/Sounds for UserNotifications.
Missing assets and native authorization/delivery failures remain observable in settings and
Sonner. No notification permission or delivery test can prove Focus presentation or audible
output; verify those on the installed app. Local ad-hoc signing is not evidence that the
signed release’s identity, authorization, or login-item registration works in production.

Turning notifications on requests OS authorization as part of that explicit action. Merely
relaunching an app with previously denied permission does not reopen System Settings.

Manual notification tests use a separate submission queue and are excluded from routine pending
and delivered-notification cleanup, including reconciliation while scheduled alerts are off.
Account/server clearing still invalidates and removes tests. Tests submit immediately and show
OS acceptance separately from visible presentation. Screen sharing/mirroring notification
suppression is a global macOS privacy setting; the app does not override it.

### Pet appearance and quick access

The Desktop pet settings page owns an autosaving color picker and a scale slider from 50% to
200% (100% by default). Use the shadcn.io color-picker component with keyboard-accessible
saturation/brightness and hue controls plus editable hex input. Invalid colors and failed
preference writes use Sonner; successful autosaves stay silent. Resizing preserves the pet’s
saved anchor or free placement, immediately updates the visible sprite and hit target, and
clamps its full resized bounds to the available screen geometry.

Clicking the pet opens a floating app webview beside it, using the app theme, shadcn cards,
buttons, and Sonner. Tray Quick access remains available when the ambient pet is disabled;
closing that dashboard does not enable the pet. Do not use SwiftUI/AppKit menus or popovers
for quick-access content.
Escape dismisses the overlay. Outside clicks or focus changes dismiss it only when unpinned. Workspace choices
filter the cached snapshot. Completion and meeting actions verify the current server/account;
account clearing destroys the overlay so stale account content cannot reappear. The native
layer owns the sprite, window placement, and authenticated transport only.

Local macOS smoke (2026-10-07): verified the new picker and autosaving scale in the installed
Local app, resized the native sprite to 200%, restored 100%, and opened the app-styled task and
calendar cards with the main window closed. Visual QA caught and corrected shrinking cards and
clipped task titles; cards retain their content height and the overlay scrolls vertically.

### Connected pet motion

**Accepted design recorded on 2026-10-07; see Current source status for the later merged slice.**
The [living pet system decision record](../../implementation/specs/2026-10-07-desktop-pet-system-design.md)
tracks the agreed interactions, engineering proposals, unresolved choices, and required evidence.
These rules supersede the earlier header-only dragging, always-above pet, and separate-window
follower design present at that design checkpoint.

The pet and quick-access card form one moving object. Opening expands the card from the pet;
closing collapses it into the pet. Repeated input reverses from the current pose without jumping.
The card reuses Today's calendar preview above tasks, supports resizing, and offers a pin action
that keeps it open and above ordinary windows. All noninteractive card surfaces initiate dragging;
interactive controls and scrolling keep their usual behavior.

Before dragging, closing may retrace the original opening. Once the open card moves, its visible
pet becomes the new collapse destination. Closing leaves the pet there, not at a previous resting
point. Drag constraints use only the card rectangle, without permanent space reserved for the pet.
Near the top of the screen, the pet hangs upside down beneath the card. Near the bottom, it peeks
upright above the card. It moves around the card's perimeter as necessary to stay visible without
restricting the card's available movement. Attachment transitions stay continuous and do not jitter.

Eight optional snap anchors cover corners and side midpoints. The cursor selects the candidate,
including when the card has hit a movement boundary. Targets remain visible during dragging;
release commits the selected placement, while moving away retains free placement. The expanded
card fits the selected corner/side; the pet adapts to the card. Compact and expanded placement
consider their own footprints and actual Dock obstruction, so space beside the Dock remains usable.
Exact Dock observation still requires native feasibility checks; do not assume a whole reserved
strip is the Dock or add unrelated permissions to inspect it.

Opening preserves the selected anchor's alignment before obstacle fitting: corners expand inward,
left/right midpoints center the card vertically along that edge, and top/bottom midpoints center
it horizontally. Anchor 4 therefore opens along the right edge, not at the desktop's center.
Pet attachment adapts afterward; it must not override the card's preferred alignment.

After 3 uninterrupted seconds idle with the card fully closed and the stationary compact pet
on an anchor, tuck it halfway into the corresponding edge with its eyes and ears facing inward.
Hover or interaction reveals the pet at its normal position; a click/keyboard activation still
opens the card and a drag still moves it. Free placement, an open card, movement, hover, or
keyboard focus suppress the tuck. Preserve the saved position and start a fresh idle interval
after interaction. The exposed face must remain reachable. The living decision record tracks
the current corner-edge and Dock/menu-bar fallback proposals separately from confirmed behavior.

The agreed animation model separates presentation states (resting, tucking, peeking, waking,
preparing, opening, open, closing, and unavailable) from drag/resize/snap interactions and placement
conditions. Pointer-controlled movement is precise; release and attachment transitions may soften.
Transitions reverse from their current pose. Direct input overrides decorative motion, and private
content teardown overrides presentation. Pinning changes dismissal behavior without relocating the
pet. Keep expressions restrained and preserve the same controls under Reduced Motion.

The accepted architecture uses one native window containing the native pet view and web dashboard.
Window movement moves both together. Separate window, placement, animation, and dashboard owners
keep geometry and motion independent of data refresh. Show valid cached content while refreshing;
account changes invalidate it immediately. Load quick-access sections concurrently with a ten-second
observation budget; a failed or timed-out section uses Sonner without hiding healthy siblings.
A ritual sync already handling durable queued writes retains its lock through persistence even if
the quick-access observation times out. Transparent animation space must pass unrelated desktop
input through. Native click-through and Dock observation remain validation requirements.

Save position and size silently after release, keeping compact-pet position, card placement, and
card size distinct per display. Persist semantic anchors and relative free positions. Preserve
the shipped single-display position through a one-time conversion; a valid new placement takes
precedence, and the old record is removed only after conversion succeeds. Restart into
the compact pet with the pin preference retained for the next opening. The cursor selects the
destination display while dragging. Display removal fits the object onto a remaining display while
preserving the old placement; reconnection does not unexpectedly pull it back. Keep it available
on ordinary desktop Spaces, respect full-screen apps, and avoid taking focus merely because pinned.

Preserve keyboard controls, Reduced Motion, display-change recovery, and immediate private-content
teardown on account clearing or disabling, even when pinned. Initial loading must leave the pet
available; preparation failures use Sonner. Suspend unnecessary animation and data refresh work
while hidden. The earlier local smoke checks above establish only the earlier implementation.


Implementation draft (2026-10-08): the worktree now contains the single-window native scene,
cursor-based anchors, separate display placements, pin/resize, adaptive attachment, 3-second
idle peek, and the shared Today timeline. The [implementation plan and evidence](../../implementation/plans/2026-10-07-desktop-pet-system.md)
records native/unit/browser checks. Keychain startup is unblocked. The installed Local app has
been checked with the main window closed: quick access renders the real calendar and tasks,
keyboard movement moves the scene, top-edge placement turns the pet upside down below the card,
keyboard resizing reflows the webview, and close/reopen preserves the moved location and size.
Pin state, Escape dismissal, and opening the main app were also exercised. The native suite has
64 passing tests. Native input also preserves the wake-up hit area, exposes only the onscreen
accessibility target, accepts the first click while inactive, and retains keyboard focus across
repeated readiness announcements before the opening animation's first frame. The hidden Tauri
owner no longer has a competing macOS blur handler. Pointer dragging could not be driven by the available macOS UI automation
because it could not target this panel for coordinate input. Actual pointer snap/release feel,
live Dock avoidance, multiple displays/Spaces, and Reduced Motion still need hands-on verification;
unit geometry tests do not establish those visual results.


Native geometry/performance correction (2026-10-08, revised after live Dock occlusion):
side peeks face inward. Avoidance takes priority over corner alignment: when a valid Dock
rectangle is available, compact and card footprints fit beside it; when metadata exposes only
an unusable full-screen Dock window, the entire reserved Dock strip is blocked for both.
The earlier assumption that unmeasured corner lanes were usable is withdrawn. Never tuck
through a blocked Dock strip; validate the entire hide/reveal corridor, not just its endpoint.
A corner may tuck into its other edge when that corridor is clear; otherwise remain visible.

Desktop widgets are not placement obstacles (decision clarified 2026-10-09). The pet and
card may overlap widgets and must stack above them. Keep the native panel one level above
the Dock, which also places it above desktop-layer widgets. Do not move a selected anchor
or hiding path to avoid a widget. Dock avoidance remains separate: observe changes at
one-second intervals while active and at gesture boundaries, refit invalid positions, and
cancel stale hiding poses when Dock geometry changes. Compact windows remain receptive to
mouse input without depending on a global mouse-move notification to become clickable.

Dock placement optionally uses macOS Accessibility access, requested explicitly from Desktop
pet settings (approved 2026-10-09). The OS owns consent and revocation; nohmi never grants
itself access. Settings show actual permission and geometry availability. Opening System
Settings reports its outcome through one Sonner toast and does not claim permission was granted.
The Dock reader only reads the Dock application's AXList role, position, and size; it performs
no accessibility actions and reads no other applications or screen pixels. OS permission is
broader than these reads, so the UI explains this specific use.

The native scene owns measurement. Accessibility IPC runs on a utility queue with 50 ms
per-call timeouts, a 250 ms read budget, a bounded child list, and at most one read in flight.
Main-thread geometry consumes a one-second cache that expires after three seconds. Invalid,
full-screen, denied, or unavailable measurements use the conservative existing fallback;
revocation discards the cached rectangle. Confirmed Dock bounds permit compact and card
footprints beside it when they fit, while larger cards stay clear. No durable job or network
is involved, and measurements are not persisted. The periodic geometry observer refits anchors
and hiding paths when permission or Dock size changes. OS changes to the AXList structure can
still make precise geometry unavailable despite permission being granted; native acceptance
must confirm the measured footprint, not merely the permission flag.

Selected anchor guides are white, independent of the pet color. Guides live in a stationary,
input-transparent overlay so dragging never expands the moving pet/card panel to screen size.
Pointer events coalesce to the display clock, with the release cursor flushed before snapping.
Ordinary movement only translates the panel; unchanged view frames, transforms, and window order
are retained. Dock metadata is refreshed at gesture boundaries, display transitions, and the
low-frequency obstacle check; it is not read on each pointer frame. Decorative sprite animation pauses during direct movement;
a settled peek only redraws its expression when needed. Relocation clears the old tucked pose.

### Pet interaction refinements (2026-10-09)

- Snapping the open card establishes both its card anchor and the compact pet's close
  destination. Closing an unsnapped, freely moved card still leaves the pet at its new location.
  Reset clears obsolete tuck geometry and uses the pet's current display and measured Dock.
- Screen-edge sleep uses physical screen clipping only; card attachment retains its separate
  half-body mask. Sprite size and its rendered layer scale together. Face details use whichever
  of black and white has greater contrast against the chosen pet color, independent of app theme.
- Desktop pet settings autosave an idle-sleep toggle and a delay of 1–300 seconds, defaulting
  to enabled and three seconds. Sleep means tucking while anchored with the card closed; hover
  and interaction wake it. Slider movement previews scale through a lightweight native command;
  releasing or completing a keyboard step persists the final setting once.
- Right-clicking the pet offers Disable pet, Pet settings, and Open nohmi in a native contextual
  menu. Disabling persists through the same serialized, account-scoped settings transaction.
  Errors open the app and use Sonner. The quick-access dashboard remains app-styled web content.
- The card has a compact header with Today, pin, and a tooltip-labelled nohmi symbol action.
  Remove the description, manual refresh, and X. Escape and outside-click still dismiss it;
  pinning suppresses outside-click dismissal. Refresh data every minute while open and update
  from newly published native snapshots without transferring private payloads in events.

### Pet reassessment: historical requirements checkpoint (2026-10-09)

At this checkpoint, live user feedback superseded the earlier implementation claims: the pet clipped
when it slept, and color changes were severely laggy and sometimes inaccurate. Existing geometry
tests do not establish correct rendering. Reproduce the actual sleep clipping at every edge
and trace color input through preview, persistence, native updates, and rendering before
choosing fixes. Review the whole interaction system for responsive, seamless animation;
do not equate passing tests with smooth native behavior.

- Remove the mouth; retain contrasting eyes.
- Place the title and header actions directly above the content without a surrounding card
  background. Actions are backgroundless except the active pin, which is filled, and the
  nohmi action, which has a visible background and the actual application logo, not a letter.
- Pinning is persistent user intent. Opening a task or other destination in the main app
  must not unpin quick access. Only explicitly clicking unpin changes pinned to unpinned.
- Remove the bottom quick actions.
- Add independent useful time-window choices for tasks, reminders, and finances: today,
  this week, this month, and the next 30 days are requested examples. Exact options and
  overdue, calendar-boundary, and finance semantics need agreement before implementation.
- Add optional morning/evening ritual cards reflecting whether enabled rituals are complete;
  incomplete enabled rituals get a prominent item at the top. Reuse authoritative ritual
  completion state. Placement and interaction details remain to be discussed.

- Pet input must closely follow the visible silhouette, including ears, scale, rotation,
  and the visible portion of a sleeping pet. Transparent margins and shadows must not open
  the pet or consume clicks intended for another app. Validate actual cross-application
  click-through, not merely a view hit-test return value.
- Add an optional “shoo” gesture: rapidly shaking the pointer over the pet moves it to the
  farthest usable anchor from the pointer. Settings must allow disabling the gesture and
  adjusting how deliberate/aggressive a shake must be. Ordinary hover, entering to click,
  or normal pointer travel must not trigger it. Shoo works only while the card is closed
  (confirmed 2026-10-09). Opening the card clears gesture history; an earlier shake must not
  trigger relocation after the card closes. Shoo never moves an open card.

Shoo design proposal, pending agreement: detect repeated substantial direction reversals
within a short time window near the visible pet, rather than speed alone. Ignore button-down,
drag, menu, and transition activity; clear stale gesture history and apply a cooldown after
relocation. Use the existing Dock-safe anchors on the current display, scored from the pointer
at recognition. Respect Reduce Motion and preserve pin intent. Start with Low/Medium/High
sensitivity choices, calibrated against actual interaction traces; thresholds and defaults are
not settled. The closed-card-only restriction above is an accepted requirement.

At this checkpoint, the user approved an evidence-first system reassessment. That approval alone
did not establish delivery; the later merged source and remaining native evidence are distinguished above.

The proposed implementation design is recorded in
[Desktop pet reliability and quick access](../../implementation/specs/2026-10-09-desktop-pet-reliability-design.md),
with its [implementation plan](../../implementation/plans/2026-10-09-desktop-pet-reliability.md).
These records preserve the design review and implementation history; proposals alone do not
supersede accepted requirements or prove delivery. The initial milestone was a measured diagnosis.

The pet’s eyes remain horizontally centered on the body in every pose, including sleep, hover,
rotation, and dragging. Eye spacing does not drift with screen position.

Pet quick-access filters are independent for tasks and reminders (Today, This week, This month,
Next 7 days, Next 30 days, All upcoming; overdue included by default). All upcoming may include
an explicitly labelled Undated group. Windows use account-local calendar boundaries; capped
results disclose the limit and link to the workspace. Finance ranges display the domain's
canonical posted-spending evidence, including unavailable/qualified states. Next 30 days is
unavailable until the domain supplies scheduled outflows. Only workspaces with pet content
appear as visibility choices.

Show rituals is opt-in. Due incomplete occurrences precede the calendar; completed, skipped,
missed, and scheduled occurrences follow it. Use the ritual's logical date and canonical state,
including overnight ownership. Opening a ritual validates account and occurrence and preserves
pin intent. Presentation revisions prevent old refresh responses from reversing newer pin state.

### Quick-access click and card refinements (2026-10-12)

A pet press remains a click until the pointer moves at least eight screen points. Only a
confirmed drag displays anchor guides; releasing a click toggles quick access once without
running drag completion. Card movement uses the same threshold for its guides.

Open, unpinned quick access owns the next outside click and its release through temporary
nonactivating dismissal panels, so dismissing it cannot also activate another app or macOS
Show Desktop. These panels exist only while quick access is open and unpinned, cover connected
displays, and disappear on close, pin, sleep, or teardown. Pinned quick access permits normal
interaction with other apps. The closed pet retains silhouette-only hit testing.

The card owns one shared ScrollArea. Its timeline expands to content height and reserves space
for the current-time badge. Timed events use Today’s calendar-tone EventCard and calendar colors;
all-day occasions use the shared OccasionCard. Task and reminder headings place the selected due
window inline in description styling, without a timezone subtitle. Quick-access and main-window
pin actions show a filled pin and an active control surface while pinned.

Quick access provides section-start scroll anchors with native proximity alignment, allowing
free scrolling within long sections. Minimal floating previous/next controls move smoothly
between reachable section starts, stop at the ends, and respect Reduce Motion. Resizing uses
the card's edges and corners; there is no separate resize button. The scrollbar sits inside
the resize edge so both remain usable.

Pet task and reminder rows compose the shared TaskItem and ReminderItem families inside ItemGroup,
including their completion, primary-action, content, and title slots. Native account-scoped
completion and stale-data guards remain the pet's action boundary.

Calendar colors in quick access are scoped to the snapshot's server and account. Provider all-day
boundaries retain their date-only meaning through the native snapshot; local all-day events use the
account time zone. An all-day occasion remains visible through the end of its local calendar day.


## Active reminders (source implementation)

Tasks and reminders store an `activeReminder` flag. Settings → Active cards owns separate
account creation defaults for Tasks and Reminders, initially off. A new item inherits its kind's
default unless explicitly set On/Off; changing defaults leaves existing items alone. The same page
pauses cards on the current Mac while ordinary notification preferences remain authoritative.
Tasks and Notifications link here rather than maintaining duplicate editors.

The native companion presents each due task or reminder in its own compact, non-activating window.
Match the shared TaskItem/ReminderItem rows: a filled 16-point completion control (rounded square for a task, circle for a reminder), medium
14-point title, the app's neutral paper/ink palette, compact padding, and red overdue metadata.
Align the left checkbox with the first title baseline, including wrapped titles. Both kinds use one compact 11-point monospaced metadata row: exact local time on the left and an abbreviated live countdown on the right (for example, “in 15m 03s” or “2h 00m late”). Update once per second with one shared visible-card clock; cache
absolute labels until the day/time zone/locale changes. At minimum height use one title line so the
time remains visible; larger cards allow two. The complete timestamp remains available as help. Keep the
full card drag surface without a separate Task/Reminder/nohmi header. Align both completion controls
to the top/start of the title row. A click opens the source or completes it; crossing a small drag
threshold moves the card instead, including when starting over a title or checkbox. The title opens the source; completion stays pending until acknowledgement.
There is no pagination, hidden-item stack, or dismissal control. Every pending item occupies its own
screen area, so completing an item reclaims space without rearranging the others.

Cards start at their smallest supported size, 240 × 64, with new arrivals placed in free visible space. Each can be dragged and resized independently from any invisible edge or the corner target; do not draw a resize grip.
Use 16 corner, midpoint and quarter-edge targets plus available slots beside other cards. Exclude
occupied footprints, including when restoring saved positions or resizing. A drop on an occupied
anchor moves only the grabbed card into the nearest free slot. Guides are faded, card-sized
placeholder footprints behind the grabbed card, with a stronger candidate highlight; never dots.
In the browser trial, reveal at most three nearby, mutually non-overlapping footprints. Keep all
valid anchors available for snapping without drawing the entire candidate map simultaneously.
New sample cards use aligned rows with consistent 12-pixel gutters; the shared divider remains
quiet with an icon button revealed on hover/focus. Unlocked dividers stop 12 pixels short of
each end; locking animates them to full length. Dividers use the same one-pixel stroke and color
as the card outline, with no doubled shared borders. Shift-clicking a join applies its lock or unlock action to every
join in its geometrically connected component. Connected destination previews square only the
corners that will touch neighbors; free destinations retain rounded corners.
Preserve the grabbed card's size and reject slots that would move through the Dock or another card.
Resolve placement through the pet's screen/Dock geometry, including its cached Accessibility Dock
measurement, window metadata and conservative fallback when precise measurements are unavailable.
Use clear corner lanes beside a measured Dock and avoid its actual footprint; keep the menu bar safe.
Highlight the candidate while dragging and align on release with the pet's 12-point inset. Free
placement remains available away from anchors; resizing an anchored card preserves that anchor, and Dock changes reposition attached cards safely.
Cards released beside one another snap flush. Square only the contacting corners and draw one
subtle divider along each shared edge, making them read as one surface. Each remains independently
draggable when its join is unlocked; a short pull separates it and restores exposed corners without moving its neighbors.

Native and browser behavior: clicking a shared border toggles that join’s lock.
Dragging any member moves its connected locked group; unlocked neighbors stay put. Shaking a
grabbed card gathers all visible active tasks and reminders into one locked, compact stack while
keeping the pointer attached. Every item remains visible, with a compact column arrangement
wrapping only when screen height requires it. Gather is also available as a menu command.
Enablement and Low/Medium/High sensitivity mirror the pet’s shoo gesture thresholds; the gesture
requires a held drag and never completes or dismisses an item. New joins default to unlocked.
The browser playground is `apps/web/public/active-cards-playground.html`, served by `python3 apps/web/scripts/preview-active-cards.py` (loopback only, sample HTML only)
or the worktree’s development runtime. The same sample-only HTML ships as the settings preview
asset; standalone controls do not save real preferences. It uses synthetic records and simulated
presence/Dock geometry, not native Accessibility or real notification delivery.

Settings live in Settings → Active cards, with device-local availability/return behavior,
starting display and anchor, spacing, position memory, snapping/slot guides and magnet strength,
new-join locking, shake sensitivity, master/semantic Earshot levels, reduced motion, text size,
title wrapping and countdown detail. Device choices update native presentation and preserve legacy
settings defaults. Display inventory uses actual display UUIDs with primary/pointer fallbacks.
The sample preview is synthetic and never mutates source items. Account defaults save in browsers;
Mac presentation controls are clearly preview-only there. The simulated Dock is always sample-only.
Focus waiting remains unavailable in this build: the required Communication Notifications
capability is unconfigured, and task/reminder-only eligibility and signed behavior are unverified.
The public API reports app-relative notification silencing, not arbitrary system Focus mode. No OS
permission request is offered. Existing wait preferences remain conservative on unknown status and
can be cleared in settings; use manual pause in the meantime.
General screen-sharing detection is unsupported; manually pause cards before sharing private material.
No maximum-visible or automatic collapsing setting should silently hide unfinished items.
Right-click always offers eight visible commands: Complete/Retry completion, View in nohmi, Snooze 15m; Separate this card, Move to edge, Reset to smallest; Gather all into stack, and Active card settings. Two separators divide these groups. AppKit alternate menu items track Shift live for group completion/snooze, Unlock this group, group edge placement and group reset. Native modifier swaps retain keyboard focus and menu geometry using platform behavior; they do not reproduce the browser’s CSS label animation. Pending or stale completion stays disabled, group completion sends individual acknowledged source operations, and a failed item keeps its own retry state. There is no per-card active-off action. Snooze persists a 15-minute account/occurrence-local deadline before removing the card and reuses ordinary notification scheduling for fallback; fresh return/delivery gates still apply.

Save size/normalized position per account, item, and persistent display UUID. Refreshes and sibling completion preserve existing windows and geometry. When a display
vanishes, fit the card onto an available display. If the screen fills, retain all windows with
reachable drag handles rather than hiding items behind pagination. Lock/display sleep hides all
cards; return requires fresh confirmation. Failure/conflict remains on the originating card with an
actionable completion retry. Settings failures use Sonner.

New cards pop in with the bundled Earshot arrival sample; acknowledged completion pops out with the bundled completion pluck. Respect the Notifications sound preference and system mute.
Coalesce arrival audio for simultaneous cards. Grab, slot selection, docking, release, separation,
resize endpoints, menu/open and completion-pending transitions use quiet cached samples and brief
pulses; a completion failure uses a short low tone and shake with the retry still visible. Do not
replay audio per pointer frame, countdown tick, routine refresh, screen lock/unlock, policy hiding or feed
removal. Explicit join lock/unlock commands play their semantic switch cue. Success audio remains reserved for acknowledged completion. Reduce Motion uses a
short fade without scaling. Never retire a card or play success audio on an unacknowledged click.

Elapsed input under 120 seconds is only one activity signal: session, loginwindow/lock and display
state also gate presentation. Quiet hours, source enablement, OS permission, and preview privacy
remain authoritative. With previews off, titles are hidden. Custom cards can appear during macOS
Focus by default; optional Focus waiting hides them when Focus is on or status is unknown after
explicit authorization. Permission state and Focus state are separate. Restoration and new ordinary
fallback handoffs require a fresh inventory. Existing cards may remain during
quiet hours, but hidden/new cards wait for the window to end.

While away, ordinary OS delivery remains scheduled. Returning reveals a still-incomplete opted-in
item after authenticated refresh. A prepared active delivery retains an OS fallback at eligible
fire time plus five seconds until the card is visible on the active Space and its receipt is saved.
Rare crash/cancellation duplicates remain possible; exactly-once delivery is not promised. The
[design](../../implementation/specs/2026-10-22-active-reminders-design.md) and
[native probe evidence](../../implementation/specs/2026-10-22-active-reminders-native-evidence.md)
record the contract and distinguish local observations from signed-release certification.

Browser trial refinement: active cards use a compact two-line layout, a 14-pixel title and an
11-pixel monospace metadata row. Exact local time stays visible on the left (tomorrow or an
explicit date when needed), with an abbreviated live countdown on the right; the complete local
date/time is exposed as help and accessible text. Pending/error states never remove the timestamp.
Context commands use semantic icons from the shared reicon registry. Earshot is a pinned optional
authoring tool under `tools/audio`; the trial preloads the checked-in local WAVs, respects master
sound controls, throttles repeated slot sounds, and does not sound on hover or countdown updates.
See `tools/audio/README.md` for reproducibility, licensing, action mapping, and evidence limits.

### Connected-card refinements

Connected cards share one outline-weight separator, including partial joins
between different sizes. Shared corners square off where a neighbor covers the
corner. Placement engages when a dragged card's footprint touches a valid slot;
the closest valid slot wins. Occupied slots remain unavailable.

While a card menu is open, Shift targets its entire geometrically connected group
(including unlocked joins): completion, snooze, unlocking, edge placement, and
resetting sizes. Releasing Shift restores single-card actions. Resizing to minimum
preserves joins and edge alignment and must not detach the card. Active delivery
cannot be disabled from a card menu; manage that deliberately in desktop settings.
Desktop sounds follow the shared contract in `../feedback.md`.

### Native active-card parity checkpoint (2026-10-23)

The native controller owns a pair-edge lock graph, independently of geometric contact. Shift-click applies a seam’s lock action across its geometric component. Pair intent and card geometry are scoped to the existing account/server store; source retirement prunes affected pairs and account reset clears them. A held drag uses the pet’s Low/Medium/High reversal thresholds to gather visible cards into a compact locked stack, preserving the continuing pointer gesture. Group slots exclude their members from occupancy, use the whole footprint, and show at most three nearby disjoint suggestions. Shared-edge buttons are accessible while their glyph appears only on hover or keyboard focus. Locking animates the one-pixel divider from inset to full length; Reduce Motion makes the change immediate. The device preference updates existing cards’ corner animation immediately without needing a new source revision.

Gathering and minimum-size reset use the configured text size/title wrapping minimum. Growing those settings reflows connected cards atomically without shrinking custom dimensions. If the scene cannot safely expand, existing scrollable cards retain their accepted geometry and locks; a later refresh retries growth when space becomes available.

Single and group minimum-size reset reflows the original contact graph and retains valid pair locks and docked outer edges. A geometry change is accepted only if every card remains on the display, outside Dock obstacles and other cards, with the original contacts preserved; an impossible reset retains the previous layout. Group edge attachment refits the component together when Dock geometry changes, including before hidden cards return. A held drag selects its destination display from the current pointer, including over the Dock, and fits the unchanged locked footprint within that display’s safe geometry. Rejected resize proposals preserve the accepted pair graph until the resize transaction settles.

Earshot audio is bundled locally and preloaded/cached, honors notification mute plus card mute/volume, coalesces arrivals and throttles repeated slot feedback. Missing samples are silent; no unrelated system-sound fallback is used. `tools/audio/render-active-cards.py` reproduces the shared browser/native pack. `apps/web/scripts/generate-active-card-native-icons.ts` generates the packaged monochrome artwork from the shared reicon registry.

The disposable sample-only app is built with `python3 apps/desktop/macos/scripts/preview-active-cards.py --build-only`; it compiles the production controller and bundles its resources without connecting to an account. Native controller, geometry, persistence, snooze, held-shake, menu and lifecycle tests establish source parity. This is branch-local implementation evidence; signed-release, real OS notification, physical sleep/display and live account certification retain their existing release gates.
