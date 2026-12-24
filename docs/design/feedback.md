# Feedback and validation

This is nohmi's toast-first feedback policy, informed by the sources below and a
source-code review on 2026-09-30. It defines the intended standard; the audit
records implementation gaps. The implementation notes below distinguish the original audit from the resulting shared behavior.

Successful background autosaves are silent. Never render a persistent “All changes
saved” message or idle success checkmark. Temporary saving feedback may disappear
when complete; validation failures and retry remain visible until resolved.

## Stable workspace geometry

Action outcomes never introduce in-flow Alerts, status paragraphs, rows, or cards into a
workspace, record, navigation bar, sidebar, or bento grid. The mutation hook delivers errors
through Sonner across the app, including uncertain writes; legacy/custom mutation callers use
`MutationFeedback` as an out-of-flow announcement adapter. Never replay a mutation from a
generic error message. Keep field corrections, drafts, idempotency identities and domain retry
controls in their existing owners. Background autosave success remains silent.

Read errors use the signed-in read recovery queue, including finance coverage and secondary
reads. Partial domain availability that still has usable records uses a Sonner notice with an explicit
retry action; keep the available records, pagination and filters usable. Feature code must use `QueryFeedback` instead of a custom load-error Alert so the shared
owner can suppress duplicates. Domain recovery that needs explicit review (partial batch results,
conflicting settings, uncertain approval) registers a `RecoveryRequest`. Its shared queue presents
one desktop dialog/mobile drawer at a time and waits behind account/read/connection recovery.
Source content remains mounted. A decision surface clears only its own initial action toast
by attempt ID, so duplicate feedback cannot cover its values or actions on a small screen. Never
clear unrelated toasts. Include companion lookup/configuration retries in that surface; do not leave the only repair
control behind its inert underlay. Domain controls decide whether to refresh, accept the latest
state, or reapply an explicitly reviewed change; generic recovery never decides to write.

Dynamic navigation attention affordances reserve their geometry before a failure. Details stay
in a popover or recovery surface. Persisted record facts, readiness constraints and field correction
are still content; do not erase them as though they were transient action feedback. Test both the
Sonner/recovery delivery and absence of in-flow feedback, and visually compare workspace geometry
before/during/after failures on mobile and desktop, including an unsaved draft and a failed retry.
Component tests of these paths use the test-only `renderWithFeedback` outlet; full-app tests
already have a Toaster and must not mount a duplicate. Assert action messages in Sonner rather
than searching inside the editor or workspace container.

## Mandatory settings feedback contract

**Sonner is required, not a preference, for every settings error and discrete action message.**
Notification tests, connection tests, permission requests, wallpaper refreshes, native actions,
updates, and routine recovery use Sonner for pending, success, and failure feedback. Do not put
these messages in inline paragraphs, status rows, Alerts, banners, or cards. Adding `role="status"`
or waiting for an asynchronous OS callback does not make inline action feedback acceptable.

Use one toast per action: loading → confirmed result. Native submission is only acceptance,
not proof of visible delivery or audible sound. Keep diagnostic next steps in the toast's
`description` or action. Do not replay a success toast from cached status when opening a page.
Errors reach Sonner, including validation, local load, autosave, and native failures; deduplicate
unchanged polling failures. Background autosave success stays silent.

Routine iPhone pull-to-refresh is Cooper's explicit exception: pulse the nohmi mark in the gap the
pull opens, in place of the system spinner (Android keeps its own), stay silent on success, and announce a failure once through Sonner. Do not add a loading
or success toast for that gesture. When several reads belong to one refresh, keep error feedback
owned until all those reads settle so they produce one result; unrelated read errors remain
visible. Explicit refresh commands and other discrete actions retain their normal toast lifecycle.

Field correction/retry controls and actual configuration/permission state may remain inline.
They supplement Sonner announcements, not replace them. Initial dataset failures use a bounded,
neutral availability/retry region inside the owning content area. Cached refresh failures preserve
existing content and use one deduplicated Sonner error with a retry action; never insert a new
freshness/error row, banner, or Alert into workspace chrome, navigation, sidebars, or bento layout.
Do not shift or cover neighboring content to announce a failed read. Useful domain warnings and
always-present source timestamps remain content, not action feedback.
Navigation/sidebar reads use shared `toastOnly` feedback even for initial failures; bounded
initial recovery regions belong inside data content, never in workspace chrome. Preserve a
compact existing menu retry when useful. If several reads fail, target the query whose missing
data blocks the action, not a different failed read that still has retained data.

Account verification is the deliberate blocking exception: when the account read fails for a
non-authentication reason, show the shared recovery dialog above the existing layout. It has no
close control, outside dismissal, or Escape dismissal; keep it open throughout retry until the
account query confirms success. A failed manual retry updates one loading Sonner toast to an error.
Never duplicate the initial dialog explanation in a toast. Preserve native server configuration
inside this recovery path. Authoritative 401 handling still clears private state and routes to
sign-in; password-reset/email-verification flows and the anonymous public landing remain usable.
Authenticated read/load failures share this recovery surface app-wide: desktop dialog, mobile
drawer. Keep one interruption at a time, with account verification first, failed reads next, and
connection reminders last. Retry only failed reads and keep the gate open through pending work
until the authoritative queries succeed. Keep drafts and existing layout mounted. Never replay a
mutation with an uncertain outcome. Authentication, permission, missing-resource, and validation
responses follow their sign-in/access/correction flows rather than an unresolvable Retry gate.
Installation-owned background checks stay outside this signed-in data gate. The initial recovery
explanation belongs in the dialog; manual retry failures update one loading-to-error Sonner toast.
Retry preserves the failed request’s scope, including the direction of a paginated “load more”
request; refreshing page one is not recovery for a failed next page.
Keep keyboard focus on Retry while it is pending and after a failed attempt. Mark it busy and
unavailable, and guard duplicate activation, without removing the focused control from tab order.
Place recovery-action Sonner feedback at the top center (the browser and the Mac) so it cannot cover a mobile drawer’s
title or retry controls.

Check connected-account health as soon as a signed-in session opens, regardless of workspace.
Use server-projected aggregate and enabled-capability health: reconnect, service attention, and
automatic retry delays warrant a reminder; ready and ordinary syncing do not. Do not infer a failure
from an old sync timestamp alone, or invent a freshness deadline in the renderer. Describe automatic
recovery honestly rather than telling users to reconnect when credentials are still valid.

Connection reminders require an explicit **Review connections** or **Snooze for 15 minutes** decision;
no X, Escape, backdrop, or swipe dismissal. Review opens the repair destination and temporarily
snoozes the reminder so it cannot obstruct repair. Store only account IDs, health-state keys, and
expiry times in session storage, scoped to the signed-in owner and app origin. A new account or
changed failure state surfaces immediately; repaired states clear their snooze. Recheck expiry on
return from a hidden tab and after the timer expires. Storage failure must still allow an in-memory
snooze. Never present a snooze as repair or permanently suppress an unresolved problem.

The app shell owns this queue and the shared `RecoverySurface`; feature pages must not repeat
connection banners. Domain adapters must use existing authoritative health contracts; providers
without a health projection need one before they can participate. These gates concern reads and
connection readiness, not every ordinary action or field-validation failure.
Recovery also owns modal priority. Shared Dialog, Drawer, and Sheet roots defer newly opening
page overlays until recovery finishes; an already-open editor stays mounted beneath recovery
and keeps its draft. Recovery’s own nested repair dialogs remain available. Do not solve this
with arbitrary delays, competing z-index values, or dismissing the user’s editor.

Successful absence uses Empty; failed reads never masquerade as an empty collection. Follow the
[data-page state matrix](system.md#data-page-state-and-recovery-contract).
Tests verify Sonner delivery, no layout-shifting error insertion, retained data, and confirmed
recovery. These rules override generic surface defaults below.

## Definitions and selection

**Sonner** is the React component library that renders **toasts**: compact,
nonmodal notifications about events. **Alert** is a persistent contextual
callout. **Field error** explains how to correct a specific input. **Alert
dialog** interrupts for a consequential decision. Visual severity (success,
info, warning, error) is independent of surface: an error does not automatically
need a banner or a modal. ARIA `alert` is an announcement role, not a visual
component selection rule.

Prefer Sonner whenever the message concerns a discrete action and missing it
will not hide a required correction, an unresolved condition, or essential
recovery. Do not add notifications to every interaction just to maximize toast
usage; a clearly changed control or visible result can be enough.

Apply these questions in order:

1. Must the user make a consequential choice before proceeding? Use a
   confirmation/AlertDialog with the object, consequence, and named actions.
2. Must the user correct input? Use a field error; use a form-level message for
   a rule that cannot be assigned to a field. Never use a toast alone.
3. Does a condition continue to affect availability, trust in data, or recovery?
   Keep its status and recovery beside the affected work. Use Alert when it
   needs callout weight, or a compact status when that is sufficient.
4. Is this the result of a discrete action with a safe, discoverable next step?
   Prefer Sonner. If the visible result is already sufficient, omit extra feedback.

| Class and trigger | Default surface | Example / recovery |
| --- | --- | --- |
| Success: the requested operation is confirmed complete | Sonner success when confirmation adds value | “Profile saved.” |
| Pending: a user action is still running | Pending button for local work; one loading toast for work continuing elsewhere | “Refreshing wallpaper…” becomes the result in the same toast |
| Field validation: missing, malformed, or out-of-range input | Persistent field error | “Enter an email address in the format name@example.com.” |
| Related-field validation: individually valid values violate a relationship | Error beside the relevant field/group | “End time must be after start time.” |
| Server validation: the server rejects correctable input | Map to field/group errors; form message if no field applies | “That email address is already in use.” |
| Recoverable action failure: save, refresh, copy, or delete fails with a known safe retry path | Sonner error; retain values, actual saved state, and the original action | “Couldn’t refresh the wallpaper. Try again.” |
| Unsaved or uncertain result: work remains unsaved, or the operation may have succeeded despite a timeout | Persistent unsaved/checking state and recovery; optional single toast to announce failure | “Couldn’t confirm the change. Check the event before retrying.” |
| Conflict: another change prevents safely applying this edit | Persistent form/section message with resolution | “This event changed. Reload it before saving.” Preserve the draft |
| Signed-in read failure: initial data cannot be displayed | Shared read recovery queue (desktop dialog/mobile drawer), with Retry | “Couldn’t load your calendar.” Never show an empty-success state |
| Stale/background failure: refresh fails but previous data exists | Retain data for transport/server failures with freshness/status; never retain data denied by 401/403 | “Showing the last update. Reconnect Google Calendar.” Avoid polling toasts |
| Capability/access/authentication: permissions, verification, or connection blocks work | Persistent contextual Alert or sign-in state | “Confirm your email to connect accounts.” |
| Temporary service limit: a rate limit or outage blocks repeated attempts | Toast for an isolated failure; persistent status if blocking continues | State a retry time only when known; do not encourage immediate retry loops |
| Destructive decision: an irreversible operation needs explicit consent | AlertDialog or equivalent deliberate confirmation | “Delete this event everywhere?” followed by a named delete action |

Classify by what the user can do next, not solely by HTTP status or by whether
React Query calls it a query or mutation. For example, a failed mutation can
require field correction, reconnecting, conflict resolution, or a safe retry.

A 403 query response removes that query’s cached data. A 401 clears cached
session data, cancels pending reads, and returns the main app to sign-in. Do not
allow a late response from the expired session to repopulate that cache or a
late mutation denial to clear a newly authenticated session.

For batches of independent actions, wait for every result, refresh successful
changes, explain partial completion, and retry only failed items. After an
uncertain disconnect, refresh its state before offering another action.

## Validation timing and recovery

- Show requirements before entry when they are not obvious. Do not mark an
  untouched or actively incomplete field invalid on first keystroke.
- Validate on submit, or on blur after meaningful entry where useful. After an
  error is shown, revalidate as the user corrects it and clear it when valid.
- Keep server validation authoritative. Preserve entered values and keep the
  form open on failure. Map known server field errors to the same field UI.
- On failed submission, focus the first invalid field in a short form. For a
  long form, multiple errors, or errors outside the viewport, show and focus a
  summary with links to the fields. This is nohmi's adaptation; GOV.UK requires
  a summary for every validation error in its own system.
- Associate error text using `aria-describedby`, mark the input
  `aria-invalid`, and describe the correction in text rather than color alone.
- A disabled submit button must not be the only indication of invalid input.
  Explain what must change. Never make the user guess why saving is unavailable.

## Sonner behavior and message quality

- Use one mounted Toaster available to each application flow that emits toasts. Mount it before
  content that can emit feedback from effects, so initial errors reach an active subscriber.
  The shared feedback layer owns positioning, durations, dismissal, and styling;
  features own the action-specific language and recovery.
- Start with 5 seconds for short success/info messages as a product default, and 3 seconds on
  iPhone, where a notice lies over the page. This is not an accessibility guarantee. Errors/actions should remain until dismissed
  or resolved unless the same explanation and recovery are persistently
  available in context. A sticky toast alone does not replace an ongoing status.
- On iPhone every notice rests at the bottom, above the bar and the round or Save button, and above
  an open keyboard. There it covers no page title, workspace menu, Back or Close. VoiceOver can
  still reach the page beneath it. The browser and the Mac keep notices at the top center.
- Provide accessible dismissal and keyboard access to actions. Verify pause
  behavior on hover/focus and ensure toast placement does not cover essential
  controls on mobile or inside modal flows.
- Update one toast through loading and result; deduplicate by operation. Avoid
  repeated background/polling failures and duplicate global/local notifications.
- Keep announcements polite for routine outcomes; reserve assertive alerts for
  urgency. Do not steal focus for a toast or announce the same failure twice
  through an inline live region and toast.
- Use success only after confirmed completion. “Sync started” is not “Synced.”
  A failed refresh after a successful write must not say the write failed.
- Name the affected action/object and give a useful next step. Avoid generic
  headings such as “Something needs attention,” raw exception text, stack traces,
  or claims such as “Nothing changed” without evidence.
- Offer Retry only when safe; offer Undo only when it really reverses the
  operation. Essential recovery must remain available after toast dismissal.
  Do not automatically retry an uncertain, non-idempotent write. Deletes and
  revocations that return “not found” on a repeat also require uncertainty
  guidance; the HTTP verb alone does not establish a safe retry.

## Undo

In Expo, `confirmWithUndo` in `apps/mobile/src/components/action-toast.ts` offers ten seconds
to reverse a confirmed save when one write restores every field the person changed.

- **Whole save.** Restore the prior note, manual date or both in one edit. Restore ownership type
  and share together, or the previous planning preference. A category change can resolve a deferred
  review, replace allocations or clear a merchant rule. Writing back the old name cannot restore
  those effects. Show plain success for category changes, including edits that also changed notes
  or dates. Never offer Undo for a pending review.
- **Revision.** Send the revision returned by the save as `expectedTransactionUpdatedAt` or
  `expectedUpdatedAt`. Only a confirmed revision mismatch warrants “It changed again since.”
  Other definitive refusals say nothing changed. A lost response leaves the outcome uncertain.
- **Session.** Leaving the editor keeps Undo available. Signing out or switching sessions
  invalidates it, even for the same account. Dismiss late results from a previous session.
- **Feedback.** Consume the action once and clear its button. Update the same toast while restoring
  and report “Change undone.” only after confirmation. Do not repeat feedback inline.

Undo for task completion predates this helper and follows the same rules in
`apps/mobile/src/features/tasks/task-completion.ts`.

## Review rubric

A feedback change passes only when every applicable check passes:

1. **Classification:** the cause and next user action are identified, including
   whether the result is known, unsaved, stale, or uncertain.
2. **Placement:** action results prefer Sonner; corrections live beside inputs;
   continuing blockers remain visible at the smallest affected scope.
3. **Recovery:** the next step works, preserves work, and remains discoverable
   after dismissal. Successful recovery clears obsolete errors.
4. **Timing:** no premature validation, premature success, or repeated toasts
   for a single incident. Persistent messages track current state.
5. **Copy:** the message identifies the problem and correction/recovery without
   blaming the user or exposing implementation details.
6. **Accessibility:** keyboard access, focus, announcements, field associations,
   and readable text work; essential information is not lost to a timeout.

Verify representative success, retryable failure, field rejection, persistent
blocker, and recovery in Settings and Today. Include narrow layouts and an open
dialog; check keyboard and screen-reader behavior directly when implementing.

## Original implementation audit (before migration)

Source review only; no runtime or assistive-technology conformance is claimed.
References identify functions because line numbers move.

| Observation | Evidence | Assessment / follow-up |
| --- | --- | --- |
| Shared Sonner and several appropriate result toasts exist | `apps/web/src/components/ui/sonner.tsx`; `app.tsx` → `ProfileSettings`, wallpaper refresh | Good foundation: profile saved, confirmation email sent, wallpaper refreshed/failed |
| Ongoing conditions use contextual Alerts | `app.tsx` → email confirmation and macOS availability | Appropriate persistence; retain these when expanding toast use |
| Shared load-error copy is used for write failures | `components/async-state.tsx` → `InlineError`; `app.tsx` → `AutomationsPage` install/run/update errors and `moveEvent.isError` | “Couldn’t load this material” misidentifies the operation; classify and route recoverable action errors to Sonner |
| Settings mixes query and action errors in a generic persistent Alert | `app.tsx` → `SettingsError`, account connection actions, `ProfileSettings`, theme update | Split validation/blockers from recoverable action outcomes; avoid blanket conversion |
| Forms expose one generic mutation error at the footer | `app.tsx` → `FormActions` | No field mapping in this component; introduce classification and field-level errors for known validation failures |
| Location is marked invalid while an unmatched search is being typed | `app.tsx` → `HomeLocationField`, `fieldInvalid` / `aria-invalid` | Delay invalid presentation until blur/submit; associated description currently explains location purpose, not the correction |
| Error text is passed through without contextual classification | `apps/web/src/api.ts` → `errorMessage` | Map known failures to useful product copy; keep diagnostic detail separate |
| Shared Toaster uses library defaults for timing/dismissal | `components/ui/sonner.tsx`; `app.tsx` → Toaster mount | Establish and verify shared policy before expanding actionable/error toasts |

Prioritize accurate error classification/copy and location validation, then
migrate eligible action feedback to Sonner. Keep load failures, form corrections,
unsaved state, and connection blockers persistent.

## Research basis

- [Sonner documentation](https://sonner.emilkowal.ski/): toast library,
  root Toaster, success/error/action/promise variants.
- [NN/g: Hostile Patterns in Error Messages](https://www.nngroup.com/articles/hostile-error-messages/):
  avoid premature validation and vague or unhelpful error presentation.
- [GOV.UK: Error message](https://design-system.service.gov.uk/components/error-message/)
  and [Error summary](https://design-system.service.gov.uk/components/error-summary/):
  identify correctable input, place errors with answers, and provide focused,
  linked summaries. Its exact page-form rules are not universal requirements.
- [W3C: Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html):
  expose status changes programmatically without unnecessarily moving focus;
  choose announcement urgency appropriately.

The decision tree, toast preference, duration default, and acceptance rubric are
nohmi policy synthesized from these principles, not a claim of one universal UX
standard or proof of WCAG conformance.

## Implemented ownership

- `lib/feedback.ts` classifies API, validation, access, conflict, rate-limit, and
  uncertain outcomes without exposing raw exceptions.
- `lib/use-feedback-mutation.ts` owns per-operation notification deduplication
  and confirmed-write versus failed-refresh semantics.
- `components/feedback-form.tsx` owns field associations, native/custom/server
  validation, focus, summary links, and retained values. Explicit field mappings
  support remote paths that differ from input names.
- `components/mutation-feedback.tsx` owns persistent mutation status;
  `components/async-state.tsx` owns query errors, stale status, and retry.
  `lib/query-client.ts` removes cached data after authoritative access denial.
- `components/confirm-action.tsx` owns consequential confirmation and focus
  return, including commands originating in menus.
- The root Sonner host covers authenticated and authentication flows, with
  five-second routine notifications and accessible dismissal. Action failures
  that have no persistent copy remain until dismissed; the installed Sonner
  pauses timing during interaction and when the document is hidden.

The migration covers Settings, Today, Calendar, Tasks, Reminders, Goals, Motives,
Automations, Mail, Finances, and authentication. Product interaction tests cover
validation, preserved drafts, load/retry, stale state, clipboard errors, and
confirmations; desktop/mobile acceptance checks cover field focus and toasts.

## Main integration audit

The 2026-09-30 integration with main (`8831d9b4`) preserves the current workspace
navigation, finance architecture, setup flows, and desktop rituals. Feedback
ownership follows the extracted features rather than the previous app-shell
locations. The obsolete calendar sidebar is replaced by the floating navigation.

The audit extends the rubric to Tasks Lists and Projects, finance editors and
reviews, mail draft autosave/send, setup, agent access, texting, desktop settings,
and rituals. Global query-error toasts are removed: polling failures stay with
their affected material, and each action has one notification owner. Uncertain
mail creation stops automatic retries while retaining the draft for reconciliation.
Concurrent mutation attempts cannot dismiss newer outcome feedback. Failed logout
retains the session and recovery action.

## Shared desktop sound pack

All nohmi surfaces outside the main app or web app—including active task/reminder
cards, the desktop pet, and rituals—use the same Earshot-authored sound language.
This is a required frontend standard. Reuse semantic cues from the shared pack;
do not invent a separate sonic identity for each feature or synthesize sounds at
interaction time. The reproducible authoring setup, pinned Earshot version,
licenses, seeds, and audit manifest live in `tools/audio/`.

Use quiet, short tactile cues for pickup, placement, resizing, and lock/unlock;
a gentle pop for arrival and gathering; a restrained positive cue for confirmed
completion; and a distinct soft cue for failure. Match cues to meaningful state
changes, not every pointer movement, hover, timer tick, or background refresh.
Preload/cache local assets, coalesce rapid repeats and group actions, and avoid
stacking voices. Completion sounds follow acknowledged success, never submission.
Use brief matching motion; honor reduced motion independently of sound.

All these surfaces must honor device sound enablement and volume, with a preview
in desktop settings. Silence remains available and all outcomes remain visible
without audio. Focus/quiet-hours behavior follows the delivery policy. New
surfaces must use this pack; existing pet, ritual, and native reminder playback
must migrate to it when updated. The browser active-card preview currently uses
the Earshot pack; this standard does not claim every native surface has migrated.

### Explaining recovery choices

Use Shadcn Items to group a saved/attempted value comparison and to explain each recovery
choice beside its action. Keep the read-only refresh step in the comparison area. Final choices
belong in the footer, with their own concise consequence descriptions: reapply on the left as a
secondary action, keep the latest saved values on the right as the primary safe choice. Stack in
that order on phones. Neither choice becomes available until the latest values have been reviewed;
this presentation must not weaken revision checks or automatically replay a write.
