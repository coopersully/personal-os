# 3. Intelligent planning

[Master plan](README.md) · [Calendar](../../design/pages/calendar.md) · [Today](../../design/pages/today.md) · [Rituals](../../design/redesigns/rituals/spec.md) · [Incoming scope](sources/product.md)

**Job.** In under ten seconds, know what needs attention and whether the day fits. Keep Today to a verdict, up to five needs, the next event and handled work. A due ritual rests above the briefing. Calendar owns the full schedule. A clear day needs no intervention.

**Assume integrated.** Keep existing free-time and day checks, private busy mirrors, shared glance, coordinator ranking, local Sunday proposals, reversible decisions and Calendar additions from agreed Mail times. An event extracted from an invitation does not send an RSVP.

### Calendar foundation candidate · Stage A · local review

The local delivery candidate retains all three original draft heads below. The first
combined checkpoint `eb44483b0` built on the merged plan `6455c5361`. Checkpoint
`de9d8a892` incorporated the local `origin/main` snapshot `e13cae99f`. Follow-up
`217ffbb18` added selection and search, quick entry, device templates and supported
local event fields. The tested candidate `fc0748f29` adds the web comparison rail.
Between `217ffbb18` and `fc0748f29`, only the rail helper, week grid, their tests
and this checklist changed. The other files matched byte for byte.

All **114 tests across ten suites** passed together at `fc0748f29` in 27.44 seconds
with one Vitest worker. These covered the Calendar service, selection and service
branches on local PostgreSQL, Calendar routes, availability, Today projection,
Today service, recurrence and the selection and time-check clients. The mounted
editor, picker and comparison results below come from separate focused runs.
This check used local fixtures and did not exercise live providers, real devices,
a full build or hosted verification.

The review fix at `2ece70919` withholds Directions for ambiguous arrival instructions.
The two mounted Calendar suites passed **90/90** in 7.10 seconds. The unchanged shared
iPhone widget `CalendarToday.swift` and `CalendarTodayTests.swift` passed Swift type
checking with the iOS Simulator 27.1 SDK targeting arm64 iOS 17. The check did not
build the widget, boot a simulator or execute the Swift tests.

The combined review source `18e9defb8` includes the privacy fix and selection
regressions `bb103f63`. It matches all eight changed files from the parallel mobile
review branch `daf238bf5`. Selection refresh `29db9670c`, uncertain local creation
`5d271cf76`, comparison labels `5403be537` and the pinned home clock `daf238bf5` were
replayed as `d65e7cad1`, `571a97896`, `f879005eb` and `18e9defb8` respectively.
The parallel run at `5403be537` passed **214/214** across six suites in 17.95 seconds.
The later grid and combined Next checks below cover the subsequent changes. Counts
overlap. Biome passed on the ten changed source and test files.

The local review source `754a1e21c` incorporates main `fb96bd5de` with no overlapping
paths. Since `fc5500ee0`, Calendar changed only the TypeScript annotation and comment
for the native link result in `89b3da121`. The mounted Next and screen suites passed
**106/106** on both sources, most recently in 8.04 seconds on the updated base. The
candidate excludes the Stage B invitation, reservation and repair changes and needs
no staged Tasks or Today code.

- TypeScript 5.9.3 found zero syntax or semantic diagnostics across the 56 changed TS
  and TSX files, checked project by project without emitting files. Biome 2.6.11 passed
  with six warnings already present on main, one date comparison and five test assertions.
  Swift 6.4 parsed all seven changed Swift files. Rustfmt 1.9 passed its edition 2021
  check for the desktop coordinator. The Git tree listing for these 64 files has SHA-256
  `6dcf9ae8b4808d20d2e6c534172074e7799c2be5c4f1a5e96c194065ac5dc24f`.
- The unchanged shared iPhone widget and test files also passed standalone iOS 27
  simulator execution via `simctl spawn --standalone` with null bootstrap and no device
  boot. Fixtures exercised decoding, cache handling and speech answers. Despite a Clang
  sysroot warning, `vtool` confirmed IOSSIMULATOR, minimum iOS 17 and SDK 27.0.
  App, widget host, UI and accessibility execution remain open.

| Source | Integration evidence |
| --- | --- |
| P1 · [PR #654 — Protect hidden calendar time](https://github.com/coopersully/personal-os/pull/654) | `bcdbdf0b5` supplies occupancy and Next. P7 extends the mounted Next view and the editor time check extends the Today service. |
| P2 · [PR #684 — Keep Calendar additions from Mail private](https://github.com/coopersully/personal-os/pull/684) | `a647e2136` supplies the local Mail action, guarded Undo and tests. The generated tool dictionary matches the earlier P1 and P2 combination `d634b1fee`. |
| P6 · [PR #655 — Keep Calendar drafts accurate](https://github.com/coopersully/personal-os/pull/655) | `d6ee301c1` plus the isolated correction `8c47cca1f` at `3e25235b5`. All six editor files matched integrated editor `f3a6d4be9` before the availability work. |
| P7 · Attendance | `7c619b897` supplies Join and Directions. All five files matched at `8b15bf333`. The final privacy fix updates the handoff and its mounted test. |
| P6 · Editor availability | `d85484126` through `ae9c21221` added time checks. `32ff5881e` bounded API inputs, `9b1db9bd9` restored source reads, `58dd1c506` fixed duplicate feedback and `4d7b928c9` stabilized the test harness. The final editor pin is `6c253c3f7`. |

Checkpoint `2d1edcf24` combined the corrected editor, attendance, occupancy and private Mail.
At `8b15bf333`, all 34 files from the integrated editor branch matched `6c253c3f7`, and all five
private Mail files matched `a647e2136`, excluding the shared dictionary and this plan.
Only the screen test in the six-file isolated editor correction changed for the new time check.

At `ec6ccbabaf`, the visibility correction `e3bc9f596` reduced mirrors without a shown source
to busy time. All 76 cases across the six Calendar API suites passed, including recurrence,
availability, Today, the calendar route and service, and private Mail additions.
Desktop correction `fc0d3e4ef` brought the source checkpoint to `35cc0d533` and changed
only four desktop files. Mac CalendarNowTests passed 10/10 under the Swift interpreter
with XCTest. Swift parsing and Rust formatting passed. Rust execution, native builds
and desktop snapshots remain unverified.

The dense timeline correction `e8fb32819` preserved both expiry boundaries and the
planning-zone midnight when 80 event boundaries competed for 60 entries. All 11 Mac
CalendarNowTests passed under the Swift interpreter. The four desktop files match that pin.
At `ced932e18`, the Directions handoff withheld locations containing lockbox instructions
or access codes. The mounted Next suite passed 54/54. The two attendance changes and
the desktop correction were the only source differences after the server run. The final
source checkpoint `f986ebf9b` matched all 45 source, test and reference files at their pins.

Hosted publication waits for the portfolio owner to schedule the update. Final review,
full candidate verification, required CI, resolved review threads and protected merge
checks remain separate gates. Real-device and live provider acceptance remain open.
The time check is advisory. A fresh occupancy check at booking and verified incoming
Mail evidence are still needed. These branches do not start automations or send invitations.

## P1 · Explain the remaining day

**Calendar occupancy and Next · Calendar owner · December 18 · partial.** At `bb7d45f75`,
the owner-scoped reader combines visible and hidden busy intervals and returns revisioned
windows only with complete coverage. Calendar Today filters hidden mirror and duplicate IDs.
Next keeps same-day event details but temporarily hides capacity during background refresh,
after failure and through offline recovery. At planning-zone midnight, yesterday’s answer
gives way to a retry. iPhone widgets, Siri and the `get_calendar_today` help and generated
dictionary distinguish unknown availability from a full day.

The hidden-hour regression fell from 420 reported free minutes to the expected 360. Focused
runs passed 13 PostgreSQL availability cases and 72 tests across Calendar Today, Next logic
and workspace operations. The local mounted run could not load `expo-router`. An intact
checkout of `bb7d45f75` passed all 19 mounted Next cases, including a deferred reconnect and
day rollover. The standalone Swift decoder, cache and speech checks and strict Swift format
lint passed. Full candidate checks, Xcode, device accessibility, Mac snapshots and live
provider verification remain open.

- [ ] **Calendar follow-up** Recheck the occupancy revision and coverage when committing a
  reservation. Verify unresolved series recovery, protected time and the remaining day
  calculation below.

- [ ] Separate display selection from authorized occupancy. Hide a busy event, mirror it and leave a recurring exception unresolved. Count known time once without exposing titles. Return coverage gaps and block booking across unknown intervals.
- [ ] Build an overfull day. Protect hard commitments, then actual deadlines, explicit priorities and flexible work. Explain the smallest remaining tradeoff. Recompute quietly on a meaningful change and verify a repeated sync creates no new interruption.
- [ ] **Calendar** build a revisioned interval view of authorized occupancy sources in the planning zone. Collapse overlapping busy intervals, mirrored blocks and accepted holds. Subtract protected sleep, travel, meals and buffers once. Keep hard constraints separate from preferences.
- [ ] Read C5 estimates and deadlines, D3 flexible windows and optional energy preferences as available. Return usable windows, infeasible work and missing inputs. Keep unknown estimates visible. Do not count disconnected calendars as free time.
- [ ] **Today** show one reason and one action. Three free hours with two hours of fixed preparation and 90 minutes of tasks should yield “30 minutes over”. Link to the arithmetic and sources. Give fixed ordering without a coordinator.
- [ ] Test overlapping mirrors, a 45-minute task with only two 30-minute gaps, DST, changing time zones and a stale source. Offer estimate calibration only after opt-in and show how actual durations affected it.

## P2 · Protect time

- [ ] For Mail additions validate the enabled preference, grant and private destination at dispatch. Keep Mail evidence out of provider notes. Reconcile by booking and organizer revision across forwards, concurrent retries and timeouts after acceptance. Expect one private event and one Undo, zero writes on invalid setup.
  - [Calendar agent integration](../../../integration/workspace-agent/calendar-agent.integration.test.ts) passed 4/4 on migrated PostgreSQL at `ca6f9403d`. The granted action checks setup and rolls back a failed channel post. Concurrent messages with the same destination, title and times create one private local event without notes. Retries respect edits, moves, deletion and Undo. Undo preserves edits, linked blocks and unverifiable legacy events. Google mutation spies recorded zero calls.
  - Automatic intake still needs M1/M8 and P3/P8 to verify the booking, organizer, occurrence, revision and time against the source. An agent-supplied evidence kind and an exact event match cannot reconcile changed forwards or provider timeouts.
- [ ] Verify [I6–I8](05-personal-intelligence.md#i6--trace-every-action) across original calendar files, series exceptions, changed invitations, cancellations and local holds. Seed a missing occurrence and a duplicated busy mirror. Confirm an audit finds both and that the owner can trace the original zone, invitation revision, actor and provider response without leaking private event details through shared exports.
- [ ] **Calendar** consume C5 requests using one source link for each reservation. Offer local time by default. Show destination and privacy before publishing a busy block. Hide private details on other calendars unless deliberately shared.
- [ ] Extend event editing across supported providers for attendees, time zone, visibility, focus or out-of-office type, recurrence exceptions, attachments, conferencing, travel and reminders. Disable unsupported combinations with a reason.
  - Partial mobile editing: nohmi-local events expose busy/free, visibility, standard/focus/out-of-office labels and reminder offsets. Updates send changed supported fields only, retaining guests, recurrence, conferencing and timing when untouched. Connected options are disabled with a capability reason. A new draft changed to a connected calendar must explicitly reset incompatible private/free/type options or return to local before saving. Invalid reminder text stays editable and blocks writes through Sonner. Focused draft, reminder helper and mounted editor suites passed **89/89** (5.82s). Native/device delivery and connected advanced metadata, attendees, recurrence exceptions, attachments and conferencing editing remain open.
- [ ] Exercise search, saved calendar sets, agenda and day/week/month navigation, keyboard move/resize, pointer drag and copy across writable calendars. Preview destination effects and keep selection on error.
  - Partial mobile delivery: Calendar picker previews a complete set and applies one versioned request through the selection API (`4601d0b4a`, lock-order repair `c60097e09`). A lost acknowledgment reads current selections without retrying the write; the preview remains and recovery explains that the outcome is unconfirmed. Owner/epoch and mounted guards suppress stale completion, and reconciled selections invalidate Calendar views.
  - Device saved sets use preset labels and opaque calendar IDs only, scoped by owner. A serialized read-modify-write preserves unread and concurrent sets; unreadable preferences refuse replacement. Existing workspace Calendar search supplies authorized result navigation. Focused `calendar-set-data`, `calendar-set-store` and mounted `screens` suites passed **30/30** (6.25s), covering atomic repeated presses, owner change during cancellation, lost response, early concurrent saves, invalid preferences, real search dispatch, authorized result navigation, set reuse after closing and deferred success/lost acknowledgment after Close attempts. Apply disables dismissal and search until reconciliation completes. Search hides settings and reserves a separate overlay region. Changed-file Biome and diff checks passed. Cross-device sets, richer search acceptance, keyboard move/resize and provider copy remain open.
  - The confirmed selection now scopes Today and event-list reads. At `18e9defb8` the mounted Next suite passed **68/68** in 3.51 seconds. With two calendars shown, hiding one removed its title, location, later event, Join and Directions and the earlier free-time claim during both failed and offline replacement reads. Retry and reconnect showed the new answer. This probe changed the shared Settings cache and did not contact a provider.
  - Source recovery `885d5a25f` and the Next regression `9c1a9c7d` cover a lost Apply response followed by a failed calendar read. Close exposes Retry on Next, Day, Agenda and Week. If the source read fails again, no stale display returns. A successful retry loads the current selection without repeating Apply. The focused hook and screen suites passed **33/33** before the combined run.
  - Local create recovery now compares visibility, busy status, type, reminders, location and notes before matching an uncertain result to a draft. A mismatch preserves the unresolved draft.
  - Bounded keyboard duration follow-through (`0a1ba9e95b52ba7ed83b9aeabd6b18cb46a6111a`, isolated branch from `754a1e21c`): Alt+Shift+Up/Down changes only the end by 15 elapsed minutes. Plain Alt remains movement and shifted horizontal arrows never move. The control accepts only writable standalone local timed events with known empty blocks/attendees, exactly their own source calendar, a revision and no recurrence. Missing metadata, connected/linked/multisource/guest events and continuation-day segments require the editor. New spans stay between 15 minutes and 24 hours and cannot silently cross a gap or repeated end. Accessible shortcut/title distinguishes duration from movement; refused changes use Sonner without inline result text.
  - Existing revisioned update and ten-second Undo are reused with duration-specific feedback. Undo is withheld if the confirmed result adds or omits relationship authority. List serialization explicitly supplies the single owner calendar (`calendar-service.ts`, fallback own-ID set), keeping the safe control reachable for ordinary local events. Three focused grid/helper/write suites passed **63/63** (9.10s), including comparison-enabled focus, modifier isolation, continuation focus, DST, fanout refusal and Undo revisions. Six changed-file syntax/semantic TypeScript diagnostics were **zero** under current Expo configuration with the repository mobile matcher declaration; six-file Biome and diff checks passed.
  - AC03 keyboard follow-through (`0eb3d4886221f75a000ff257ae8e18729a7fc324`): narrow overlap groups reserve a visible lane for the focused event instead of replacing it with overflow. Mounted 96-pixel lane probes extend the middle event into a three-way overlap and preserve its exact DOM node and focus on success and rejection. A synchronous grid write lock rejects a second separate press before it can replace the first pending preview; deferred success plus an explicit failed reread retains that first confirmed span. Final three suites passed **66/66** (9.11s), seven-file syntax/semantic TypeScript diagnostics were **zero**, and seven-file Biome plus diff checks passed. Earlier 63-test receipt is historical; no new native or live-write evidence is claimed.
  - Shared Undo follow-through (`d1fef96d04a2172dfd55f3e2cdbb2819dd8a0388`): grid previews consult the write hook's synchronous lock before any optimistic replacement, including while an Undo is pending. The added mounted WeekGrid test uses real `useEventWrites`, QueryClient invalidation and an actually rejected `listEvents` refetch: deferred Undo → second shortcut → confirmed Undo → error-state query. It retains original duration and keyboard focus, sends exactly two updates (resize and Undo), and does not rely on invoking a rejected mock outside the query. Four focused suites passed **94/94** (13.78s); eight-file syntax/semantic TypeScript diagnostics were **zero**, and changed-file Biome/diff checks passed. Earlier mock cache-rendering checks remain narrower evidence.
  - Still open: pointer resize, connected or recurring duration changes, multi-client/live acceptance, native keyboard proof and complete frozen-candidate verification. These checks use the captured relationships and existing server revision guards. A mirror or guest attached after that snapshot remains a server authority/revision race to verify; this UI slice does not introduce a new atomic no-fanout API. Stage A and prior delivery branches remain unchanged.
- [ ] Reconcile source revisions, cancellations, mirror updates, changed permissions and external moves. Prove one visible event, no mirror loops and no duplicate provider write after a timeout. Preserve the original when a destination copy fails.

## P3 · Invitations and booking

- [ ] **Calendar** link organizer, UID, sequence, response status and exact source message. Verify changed and cancelled invitations against the provider. Reuse the [intake evidence](https://github.com/coopersully/personal-os/issues/41) where applicable. Treat message content as untrusted.
- [ ] Present “accept this invitation?” only with current availability. Offer accept, maybe or decline because the provider distinguishes them. Show who receives the response and optional note. Require a person to confirm outward effects. Record a pending response until confirmed.
- [ ] Publish revocable availability links with duration, zone, expiry, lead time, booking windows, buffers, calendar set and location or video policy. Only expose free slots. Recheck occupancy atomically when a visitor books.
- [ ] Add controlled reschedule and cancellation. Test two visitors racing for the last opening, a withdrawn link, changed organizer, uncertain RSVP delivery and a private event title guessed through public responses. Never offer Undo for an already sent invitation.

## P4 · Plan and repair

- [ ] Reuse the Tasks handoff for an explicit Monday in the planning zone. The coordinator alone assembles one plan per owner and week. Run Calendar first with old picks, retry with current picks and skip. Preserve opt-in, skips and existing holds. Never invent a one-hour estimate or duplicate a prompt. Test next-week eligibility.
- [ ] Allow a tentative local hold without publishing availability or contacting guests. With opt-in off, propose a move. With opt-in on, move only an eligible flexible private reservation within the chosen window. Recheck grants, deadlines and availability at commit. Verify Undo, revocation, a pinned block and a concurrent invitation.
- [ ] **Tasks** supply eligible commitments, flexible windows, priority and reasons through C9. **Calendar** supplies feasible slots and conflicts. **Coordinator** ranks combinations without workspace write authority. Move Sunday planning to the coordinator automation and post decisions to Today. Keep manual planning in Tasks. Migrate any legacy Sunday template, pending holds, skipped weeks and history without starting an external schedule or issuing duplicate suggestions.
- [ ] At Sunday planning or a midday reset ask “move the draft to 3 pm?” Show the displaced work, cost and reason. Offer another time, split, defer or edit from detail. Protect fixed appointments. Keep skipped cards out until a material change.
- [ ] Revalidate task and calendar revisions on acceptance. Record each child effect independently through I4. Replan only affected items after a new meeting, late start or interruption. Preserve accepted work if another slot fails.
- [ ] Complete Calendar channel views, editable steps and durable maintenance history. Show additions, source links, pending actions and Undo on supported clients. Preserve the agreed-time rule and exact grants in the [agent contract](../../specs/workspace-agents.md).
- [ ] Test disconnection between selecting tasks and booking, resuming a partial week and conflicting concurrent moves. A repeated message creates one event. A proposed time without agreement creates none.

## P5 · Daily charts and payday decisions

**Today and decisions · mobile edit links.** The [ritual editor](../../../apps/mobile/src/features/rituals/settings.tsx) keeps the legacy Morning default when the link omits the kind. [Route cases](../../../apps/mobile/src/features/rituals/rituals-mounted.test.tsx) cover Morning, Evening and the overview fallback for Sunday, payday, empty, repeated and malformed kinds. Settings migration, saved responses and old-device alerts remain separate work.

- [ ] Keep only morning and evening charts as rituals. Edit them in Tasks and show them in Today. Retain history and export, migrate existing settings and suppress retired triggers and alerts on old devices.

- [ ] Extend Ask, Show and Decide with Tasks and Calendar sources. Render the native decision inside the ritual when supported. Respect the same version, Undo and permission rules. Save progress on interruption and leave optional steps skippable.
- [ ] Let an authorized host propose a chart edit or prefill an answer with provenance. Accept, correct or skip with one gesture. A suggestion is never a recorded answer. Honor the history access switch and remove stale proposals after edits.
- [ ] Display only unresolved F12 choices via M3. Preserve the receipt and decision revisions across refreshes. Retire the legacy payday ritual without losing responses. Preview allocations, route approval to Finances and withdraw reversed pay.
  - Built December 22 in Finances: the [payday questions](../pr-payday.md) with Undo and reversal. Showing them in Today’s own stack is tracked there.
- [ ] Connect morning choices, midday repair and evening cleanup. Offer a bounded inbox preview and tomorrow's remaining work. Revalidate on return, support manual preparation and avoid duplicate morning and ritual alerts through M2.

## P6 · Enter once and compare zones

[Calendar comparisons](standalone.md#calendar) · Use P1 availability and P2’s event editor.

- [ ] Open quick entry from a selected slot, keyboard or phone. Parse “dentist Tuesday 2–3 pm in London” into editable title, location, time and zone. Show the actual date, calendar, duration and conflicts on the grid before saving. Ask whether London means a place, a clock or both if ambiguous.
- [ ] Save a reusable event template with duration, destination and reminder offsets. Preview the next instance. Leave guests, meeting credentials and private notes out by default. A changed calendar permission must leave the draft recoverable.
- [ ] Pin a named second zone beside the time rail and show both dates at selection, including on narrow screens and in the accessible label. Offer a temporary display zone with a clear return to home. Changing display must never rewrite an instant or shift an all-day birthday.
- [ ] Preserve the series’ local wall time and originating zone. Flag a skipped hour and offer both instants for a repeated hour. Recheck availability when the zone or calendar set changes. Test a hidden busy calendar and two regions changing daylight saving on different weeks.

### P6 delivery evidence · DST draft editing

**Status: partial. Owner: Calendar editor implementation owner.** Existing timed/series drafts
use their stored originating IANA zone; new timed drafts use the account planning zone. This
bounded editor correction does not complete the P6 outcome boxes above.

- Timed drafts reject skipped minutes without silently changing entered input. Repeated minutes
  offer both instants with distinct accessible offset labels, preserve existing second occurrences
  and maintain whole-minute duration through incomplete input, correction and occurrence switches.
  Explicit end edits take precedence. Metadata-only saves omit timing fields.
- Local all-day conversion uses account-zone boundaries for serialization, preview and readback,
  retaining the timed source zone for toggle back. Existing all-day calendar dates remain intact.
  Return navigation uses the account zone. Timed create-retry matching compares instants even
  when a provider returns a different zone or date.
- The zone footnote uses the resolved interval, with a neutral IANA zone for unresolved input or
  a clock-change interval. Candidate resolution has a bounded 128-entry cache. Calendar-owned
  time-only controls use UTC so today's native DST transition cannot normalize another date's
  valid clock; selected-date/source-zone validation remains authoritative. Shared picker code
  is unchanged.
- Historical initial evidence: **67 tests in two files** passed at
  `d02308474127a4c32fd236ff0c44143cf4c5cf29`, followed by **69 tests** at published `d6ee301c`.
  These earlier account-zone editor candidates did not prove faithful iOS clock display or
  originating-zone editing; their clearance was withdrawn for the identified picker gap.
- Historical integration evidence: **138 tests across five Calendar suites** passed in 106.21
  seconds at `8cd187f1`, including source-zone cross-client editing, local all-day conversion,
  and the actual iOS picker implementation under a simulated transition-day clock. The isolated
  correction at `8c47cca1f` contains only editor changes on top of `d6ee301c`, with no P1/P7
  commits or merge history.
- Current isolated evidence: `nice -n 15 pnpm exec vitest run
  apps/mobile/src/features/calendar/event-draft.test.ts
  apps/mobile/src/features/calendar/event-screens.test.tsx
  apps/mobile/src/features/calendar/calendar-time-picker.test.tsx --maxWorkers=1` passed **77 tests
  across three suites** in 41.60 seconds at `8c47cca1fe7c1a92174e6b8ac956ded37cef5c57`.
  The runtime and test files were verified unchanged from that commit; only this evidence record
  changed during verification. This supersedes reliance on the historical/integrated receipts for
  the isolated correction. Real device and full acceptance limits below still apply.
- Remaining for the earlier DST correction: second-zone rails, global display-zone switching
  and live verification of zone and hidden calendar changes. The editor
  cannot move existing events to another calendar and does not repair bad/missing provider-zone
  provenance, unsupported recurrence rules or provider exceptions. Provider recurrence expansion,
  native device appearance, narrow-screen and real assistive-technology behavior, live multi-client
  operation and complete frozen-candidate verification remain unverified. The Calendar outcome
  lead owns integration and final acceptance; wider P6 boxes remain open.

- Owner editor availability follow-through: `GET /v1/calendars/time-check` requires the account
  owner and Calendar read scope, bounds spans to 31 days and responds `Cache-Control: no-store`.
  It reuses P1 authorized occupancy independently of display selection and returns only
  `busy`, `free` or `unknown`, with no event, source or hidden-calendar detail. Self exclusion is
  admitted only after owner-scoped event lookup and rejects a mirror as the editing target;
  P1 excludes that owned event and its owned mirrors. No writes or booking authority are added.
- Editor UX is coarse-only: a known overlap, no busy time found in the latest check, or an
  unconfirmed check. Title-bearing conflict navigation remains in the separate event detail
  section. This avoids mixing the old shown-event cache with authoritative occupancy or revealing
  a calendar the person just hid. Requests are cancellable and keyed by owner/session epoch,
  span, edited-event revision, selected source state and zone. A result has a 30-second lifetime,
  reevaluated every second while mounted; refresh, known offline state, failure and changed
  inputs withhold the prior result. Native online state is not a reachability proof: an unseen
  disconnect may leave the last successful check visible until expiry. Copy reports a latest
  check, not a guarantee that a future booking will succeed.
- Explicit retry first confirms sources, then checks occupancy. Failed source recovery, a changed
  owner/span/selection or an unconfirmed response cannot announce success. Feedback uses one
  Sonner lifecycle with a 15-second deadline and neutral completion wording. Routine/periodic
  occupancy read failures are scoped to this UI and do not duplicate global action notices.
  Source retry holds feedback on the exact owner/session source Query and releases ownership in
  `finally`; immediate press locking and disabled controls prevent repeated retry toasts. A real
  source-query failure under the production query client yields one failure toast, with subsequent
  unscoped failure proving feedback ownership was released.
- Availability evidence: four focused mobile/client suites passed **84 tests** in 50.88 seconds
  at `58dd1c50`, including the production query client's feedback policy, source recovery,
  changed selection and existing editor/block screens. A hook-order-only test-harness correction
  at `4d7b928c` subsequently passed all **5 hook tests** in 5.86 seconds; runtime bytes were unchanged. The two API suites passed **13 tests**
  in 4.05 seconds in the API owner's isolated dependency view at `32ff5881`; all four API source
  and test files remain byte-identical here. Runs used `nice -n 19`, `--maxWorkers=1`,
  `--testTimeout=60000` and `--hookTimeout=180000`. No complete type/build/runtime verification
  or live provider acceptance is claimed. Wider P1/P6 outcomes remain open.

### P6 delivery evidence · Editable quick entry and device templates

Clean A follow-up branch is based on `de9d8a892`. It replays the standalone P6 delivery
`d4717df1`, versioned selection API `4601d0b4a` plus `c60097e09`, picker/search `244f35445`
and local fields `043362ac` without unrelated branch ancestry. Runtime and focused-test blobs
match combined checkpoint `2736875f5`; no new integrated test run is claimed. Earlier focused
receipts are reused below. Full frozen-candidate and device verification remain open.

**Status: partial. Owner: Calendar mobile editor.** New-event phone forms accept a bounded
weekday/time-range grammar, optional place, London/New York/Tokyo names and explicit valid IANA
paths. A recognized place/clock ambiguity requires Place, Clock or Both before applying a preview.
The selected calendar-day context is retained. Preview updates editable fields only; saving remains
an explicit action using the existing DST validation and advisory occupancy controls.

- Compare clocks shows both complete local dates/times and elapsed duration in the editor, without
  rewriting instants or all-day dates. This is not a second time rail or a global display switch.
- One reusable safe template per account is stored on this device using the existing Expo secure
  storage/browser preference pattern: opaque destination ID, duration and numeric reminder offsets
  only. No title, location, notes, guest, invitation or meeting credential is copied. Reminders are
  available only for local calendars because connected providers do not write them faithfully.
  Reads cannot supersede a newer save; invalid offsets and failed storage leave the draft intact.
- Applying a template uses the selected source-zone instant, including the second repeated hour.
  Invalid/all-day drafts cannot announce application. A destination losing write permission leaves
  the same form and draft mounted for correction; no automatic event or provider write occurs.
- Evidence: **88 tests in four focused suites** passed in 7.51 seconds at `e657255a` using
  `nice -n 19`, `--maxWorkers=1`, `--testTimeout=60000`, `--hookTimeout=180000` (quick-entry,
  safe-template-store, event-screens and event-draft). Mounted tests cover the requested London
  phrase, editable preview, safe reuse after remount, invalid offsets, destination loss and stale
  read/save races; pure tests cover owner isolation, storage failure, selected-date context and DST.
- Save follow-through: per-owner writes are serialized across editor instances, reads wait for
  pending writes and repeated save commands are disabled immediately. A slower earlier write
  cannot replace a newer template. Store/editor focused recheck passed **51 tests in two suites**
  in 5.91 seconds at `48f5bada` with the same worker/priority limits; earlier four-suite receipt
  remains the broader parser/editor evidence.
- Independent follow-through: weekday resolution checks candidate instants before advancing a
  week, preserving a future second occurrence on the current DST Sunday. Applied template offsets
  synchronize with the editable field and can be cleared after switching to a connected calendar.
  Unwritable destinations cannot replace the previous template. Unpreviewed text/offset edits
  activate discard protection without enabling event Save. Four focused P6 suites passed
  **92 tests** in 6.75 seconds at `52bdb446` with the same priority/worker limits; this branch's
  P6 runtime/test files are identical to those exercised on the local P2 descendant.
- Remaining: broad natural-language/overnight parsing, on-grid preview, arbitrary zone search,
  second-zone rails, cross-device/server templates, recurrence/provider reminder support and real
  native storage/device/assistive-technology verification. Full frozen-candidate verification and
  independent final acceptance remain pending; wider P6 checkboxes stay open.

### P6 delivery evidence · Read-only comparison rail

**Status: partial. Owner: Calendar browser grid.** Isolated comparison branch starts at
`217ffbb18`; initial runtime and focused tests were committed at `1ede499305c208836aa39ab125aca6b8004f8f2d`.
The half-hour and scroll-anchor correction is `5f60e219359e9c1357d40dcfd003c06da88f0d8c`.
The browser Week timed grid can add one named London, New York or Tokyo companion and remove it.
Home-zone slots, event times and ordering, create/move semantics and all-day dates remain authoritative.
Each day resolves both selectable half-hours independently instead of sharing a weekly offset. Comparison
labels include the actual local date and offset, including cross-midnight dates, skipped home
times and both occurrences of repeated half-hours. Enabled new-event hour labels include both dates;
removing comparison restores their original labels exactly.

- Companion stripes reserve 150 pixels beside each timed day column and event lanes retain a
  96-pixel minimum. Existing horizontal scrolling handles a narrow viewport, while controls wrap
  and provide 44-pixel targets. The stripe does not sit over the day section or its drag targets.
  Clock readings are memoized by days, home zone and comparison zone. Existing ResizeObserver
  measurement observes the event section and only updates the measured lane width.
- The initial comparison helper and mounted browser-grid suites passed **39/39** (6.48s) with
  `nice -n 19`, `--maxWorkers=1`, `--testTimeout=60000`, `--hookTimeout=180000`.
  Tests cover different New York/London transition weeks, gap/fold labels, cross-midnight slot
  labels, add/change/remove, unchanged all-day and timed event labels, and reserved stripe/lane
  geometry. Existing drag, keyboard and create tests remain green. Four-file Biome and diff checks
  passed. No API, global preference, event mutation or provider call was added.
- Partial-transition follow-through: Lord Howe October 4, 2026 marks 02:00 skipped and
  02:30 valid. April 5 resolves 01:00 once and 01:30 twice. Each enabled half-hour has its own
  accessible create target and exact comparison label. Comparison mode doubles hour spacing to
  96 pixels so both half-hour targets retain 48-pixel hit areas and repeated readings stay within
  their reserved half-row. Home event positions and drag calculations scale together. Disabling
  restores original spacing and labels. Toggle handlers capture the scrolled home minute before
  DOM shrink can clamp scrollTop, then layout restores that minute. Changing the displayed week
  still uses its normal opening rule. The two suites at `5f60e2193` passed **44/44** (7.05s) with the same
  priority and worker limits, including pure and mounted Lord Howe probes, unchanged default
  behavior and a scrolled enable/remove round trip. Four-file Biome and diff checks passed.
- At `daf238bf5` the grid suite passed **39/39** in 5.95 seconds. Four Chromium checks
  with the actual Week grid and fixture inputs covered Lord Howe gaps and repeated times at
  390 × 844 and 1280 × 844. The home clock stayed pinned at the left edge after 130 pixels
  of horizontal scrolling. Compact labels retain the home time beside the comparison date.
  Two further Chromium fixture checks at those widths exercised same-day and cross-day
  mouse drags after horizontal scrolling, rejected drops on the comparison stripe and
  verified that overlapping events stayed in two separate lanes. Native gestures remain
  unverified.
- This remains a session-only browser Week presentation. Native Day/Agenda, arbitrary named
  zones, persisted comparisons and complete P6 journeys remain open. The component checks
  did not verify a deployed browser session, physical device, assistive technology or the
  full candidate. Existing editor comparison and its earlier evidence remain separate.

## P7 · Negotiate and attend

- [ ] From a conflicting invitation offer the nearest viable time, then alternatives. Compare both local dates, guest availability where authorized, private buffers and unknown coverage. Never reveal a hidden event title or treat an inaccessible guest calendar as free.
- [ ] Preview the organizer, note, affected occurrence and response status. Use a provider counterproposal when supported or open an editable Mail reply. Preserve the current invitation until the organizer updates it. Reconcile acceptance, refusal, cancellation and a crossed update using P3 identity.
- [ ] Open a validated meeting link or directions from the next event in one action. Keep the original event accessible if the handoff fails. For hybrid events show both choices. Attach personal prep notes and linked tasks privately to the right occurrence and exclude them from guest updates and busy mirrors.
- [ ] For an in-person event show travel mode, origin, estimate age and proposed leave time. Support a manual buffer without location access. Recompute after a move, count the interval once in P1 and retire a stale departure cue through M2.
- [ ] Test a declined proposal, removed guest access, changed conference link, duplicate invitation and unavailable route. Never auto-send an alternative, start recording or infer attendance from opening a link.

### P7 delivery evidence · Attendance handoffs

**Status: partial. Owner: Calendar attendance implementation owner.** The bounded mobile slice
adds direct Join and Directions actions to Next and detail, including both choices for a hybrid
event. It follows the existing HTTPS/no-credentials join policy and encoded Google Maps destination
pattern. Cancelled events and unsupported link schemes cannot offer attendance actions. A handoff
updates one Sonner toast, reports only device acceptance and leaves the source event available on
failure. No provider write, guest response or attendance inference is introduced.

Handoffs re-read the event and source calendars, require exact event/link identity and known healthy
source metadata (remote sources synchronized within six hours), and fail closed on unavailable
health. This bounds cached use but does not prove a provider has no newer unsynchronized update.
Browser handoffs reserve an empty tab during the click, detect blocked popups and close the tab
on failed verification; feedback confirms only a navigation request. At `bfcccdaa9`, Directions requires the
entire location to match a supported street or labelled room, including any unit and
postal ending. It never clips notes into a guessed address. Mounted private bookings
containing a passphrase or spare-key directions produced no tab, navigation or native
URL call. Supported addresses and independent HTTPS joins remained available. Venue
names and unfamiliar address formats may lose the shortcut. The event text stays
readable and the format check cannot establish the truth of a supplied address.

At `2ece70919`, the mounted Next and Calendar screens suites passed **90/90** with
mocked browser and native handoffs. Private reservations containing “use 4832 to
enter”, unlabeled numbers and alternate arrival instructions opened no tab, requested
no navigation and called no native URL handler. Ordinary street, room, US and UK
postal examples kept their full destinations. A separate HTTPS meeting link remained
available even when Directions was suppressed.

Focused verification: `nice -n 15 pnpm exec vitest run
apps/mobile/src/features/calendar/today-view.test.tsx
apps/mobile/src/features/calendar/screens.test.tsx --maxWorkers=1` passed **61 tests in two suites**
in 25.00 seconds at `a3b862d261c1be9ee082593b81740e083c8c1ce4`. This includes the final P1 cache
and reconnect guards, hybrid choices, removed links, guest-decline separation, source health,
fresh identity verification, popup refusal, failed handoff, offline metadata and map disclosure
filtering, including separated access codes and door/gate/entry codes. The earlier failing mounted run exposed online-state leakage between cases; explicit
online and query-cache cleanup resolved it without changing P1's runtime guards.
Real OS/browser handoff, native layout,
assistive technology and route availability remain unverified. Counterproposals, private prep,
travel estimates and the wider P7 acceptance journey remain open; the outcome lead owns integration
and final acceptance. The event contract does not identify the current person's attendee response;
a guest's decline cannot establish that the owner declined. Owner-declined filtering remains a
contract dependency. Offline metadata stays readable while actions are suppressed, including while
a paused read reconnects. All P7 outcome boxes above remain open.

## P8 · Calendar upkeep

[Operating rules](../../product/workspace-stewardship.md#calendar-upkeep) · Extend P1–P4 and P6–P7 around the existing agent’s agreed-time evidence and conflict records.

- [ ] Bind each repair to all conflicting record revisions, reservation ID and availability revision. Recheck together at acceptance. Cancel the conflicting event and accept the old repair. Expect zero moves. Reintroduce it at a new time and expect one fresh proposal.
- [ ] Confirm selected calendars, destination, accepted evidence kinds, planning zone, working hours, meals, buffers and sharing preferences. Preserve free-time checks without an agent. Explain incomplete coverage before offering alternatives.
- [ ] Validate bookings against source, UID, organizer, sequence, occurrence and existing events. Test a ticket, an explicit acceptance, a forwarded duplicate, a tentative suggestion and a changed booking. Create only an enabled private event with the given time and Undo. No guessed time or guest effect.
- [ ] Recompute after updates, cancellations, travel changes and task revisions. Collapse each conflict set into one decision with its affected records. Keep accepted fixed events intact. Never offer a stale slot or double-count travel and mirrored busy time.
- [ ] Rank feasible alternatives by hard constraints and disruption. Show the proposed local move and what gets displaced. On yes, recheck both ends of C5 and the selected calendar. If the slot disappeared, recompute without writing. Keep outward replies and publication in the explicit P3 or P7 flow.
- [x] Feed candidate times into the coordinator’s Sunday review ([week plan](../pr-week-plan.md)). Preserve the incoming limit of seven proposed cards and half the free waking time, subject to tighter current capacity and Tasks limits. Deduct accepted holds once. Show what could not fit without creating a second task or appointment.

## P9 · Prioritize the full day

[Priority rules](../../design/pages/decision-inbox.md#which-item-comes-first) · **Today and decisions** owns selection in the [glance service](../../../apps/api/src/today-glance-service.ts). The first slice orders all rows returned by the existing workspace reads and validates the coordinator’s five-row ranking. The [service tests](../../../apps/api/src/today-glance-service.test.ts) exercise the preview, complete schedule decision list and checklist together. Mail still limits its own results. Full priority bands and reliable totals need P1 availability, M3 revisions, M9 grouping and owner coverage beyond the current reads. P10 owns navigation and Undo.

- [x] Select from all returned needs before clipping the preview and checklist. [Commit `02c37f707`](https://github.com/coopersully/personal-os/commit/02c37f707da131bbd13657adb802d65a5ce0d78a) passed 38/38 focused service tests with `node_modules/.bin/vitest run apps/api/src/today-glance-service.test.ts --maxWorkers=1`.
- [ ] Exercise a sixth, urgent Mail item, no agent, a ranking timeout and duplicate ranked IDs. Keep all authorized decisions reachable. Exclude the full need set from the checklist before either limit, including linked reservation-only rows. In the worked morning reconcile seven needs, six decisions, five summaries and two checklist entries through reranking and Undo. Withhold exact totals for incomplete sources.
- [ ] Use the owner’s earlier stale signal or the shared freshness limits of Mail 2 hours, Calendar 6 and Finances 24. Test just before and after the boundary on Today, widgets and the morning briefing. A stale source cannot support “you’re clear”. Verify a repair counts as a need only.
  The [service boundary case](../../../apps/api/src/today-glance-service.test.ts) pins the three limits and reads each workspace exactly at its limit (covered, “You’re clear” in Today and the morning briefing) and one millisecond past it (stale, naming that check, no “clear”). Widgets and the repair-as-need check remain open.
  **Owner signals.** The [Today wiring](../../../apps/api/src/today-glance-wiring.ts) now follows Mail’s own read capability: an unavailable read makes Mail stale and a read needing reconnection makes it failed, however recent the last sync ([wiring test](../../../apps/api/src/today-glance-wiring.test.ts)). Finance already passes its own stale state. Calendar’s owner signals (reconnect or operator recovery) already reach Today as source health and count as failed. Calendar’s 15-minute playbook limit governs stewardship evidence for writes, not the Today verdict, so Today keeps the shared 6-hour limit.
- [ ] Define a dated candidate set per authorized caller with stable need and decision IDs, latest source revisions, current outcome, blocked dependencies, confirmed times, estimates and coverage. Combine M3 decisions with direct tasks and Mail actions. Collapse a task, reminder and decision only where the same action resolves them.
- [ ] Establish the latest useful action time using P1 availability, travel, preparation, cutoffs and the planning zone. Handle date-only deadlines, missing durations, an overnight event, daylight saving and a future bill requiring attention today. If time has run out, ask the owner for a viable recovery.
- [ ] Rank the complete set server-side or merge equivalent ordered pages with proof that no unseen row outranks the fifth. Require per-source totals and coverage separately. Test a Calendar clash on a late page against five routine Mail rows. Give the clash first place even if the coordinator cannot return a ranking.
- [ ] Implement stable bands and tie-breakers. Move the actionable prerequisite up once. Exclude waiting children, flag cycles for repair and preserve independent choices. Re-evaluate when a constraint or grant changes, the last usable slot approaches, the day rolls over or a deferral ends.
- [ ] Retain the fixed overdue, timed, due and plain Mail path with no agent. With assistance, compute the top set before sending the permitted rows to the coordinator. Validate every ID and reason, hard ordering constraints, selection revision and expiry. A stale response cannot demote new work.
- [ ] Publish uncapped, distinct needs and decision totals for the selected scope, a stable route to all results and a separate indication of incomplete coverage. An exact total must reconcile to traversal of all pages. Keep excluded accounts out of counts, badges, reasons and overflow labels.

## P10 · Make Today readable at a glance

[Briefing example](../../design/pages/decision-inbox.md#a-morning-with-seven-needs) · Reuse the [glance contract](../../../packages/domain/src/today-glance.ts) and [briefing](../../../apps/mobile/src/features/briefing/today.tsx).

- [ ] Rearrange and hide supporting cards independently of the verdict and Needs you. Verify that customizing the board, restricting a workspace and disabling a source have distinct effects on access and counts.
- [ ] Render the resting chart, verdict, Needs you, daily checklist, next event, handled recap and coverage in the proposed order. Keep the verdict and decision entry reachable regardless of board pins. Omit empty sections and avoid a repeated heading when one row is enough.
- [ ] Lead each need with an action or question and one line explaining the timing or consequence. Show workspace name and a semantic mark. Open the correct record in one tap. Preserve visible labels, text scaling, keyboard order and screen-reader context on narrow screens.
- [ ] Cap the preview at five, label urgent overflow and make See all include direct work. Open the decision count at M9’s due-today scope. Fill up to three checklist places with other Tasks items, excluding the full needs set. Preserve collapsed completions and genuine Undo after midnight or a second-device edit.
- [ ] Reuse Calendar’s next event, validated join or directions link and leave-by time. Open Calendar for detail. Expand handled work to distinct I6 outcomes since local midnight. Exclude retries, duplicated notices, reversed effects and actions still pending. Keep user completions separate.
- [ ] Exercise a fresh quiet day, later-only choices, verified needs plus a stale bank, failed first sync, unconfigured account and restricted grant. A stale verdict must name the correct last check. Offer only an actionable repair. Test that no notification or widget says clear on missing coverage.
- [ ] Preserve compatible decoders or bump the payload version before a required change. Validate old widgets, menu bar, Siri, morning notification and installed clients against the same day and access state. Keep locked defaults private and refuse stale widget actions.

## Acceptance journey

- [ ] Replay the seven-need morning. Show five needs, two additional checklist items, one next event and six decisions. Move the private block, observe six needs and five decisions with the next row visible, then undo. Verify counts, order and private coverage on a second device.
- [ ] A confirmed booking and a tentative reschedule arrive together. Add only the confirmed time. Offer one clash repair. Before accepting, cancel the booking at the provider. The proposal expires, the task stays put and nobody receives an RSVP.
- [ ] Create a meeting across midnight in two zones. Find a conflict, propose an alternative and accept an organizer revision. Confirm one occurrence, one updated departure cue and no private note in the invitation. Repeat as a remote meeting and join directly.
- [ ] Run a Sunday proposal, receive a booking across a time change, repair the day, decline one suggestion and undo another. Verify no hard event moves, no duplicated time, and an honest partial result when the provider fails.
- [ ] Replay a paycheck twice and reopen Today on another device. Confirm one payday decision set, one recorded answer and no budget mutation without approval. Measure orientation under [F8](06-product-completion.md#f8--release-and-research).
