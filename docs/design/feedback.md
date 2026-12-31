# Feedback: when to show a toast, a message in the form, or nothing

This is the only policy for telling someone what happened. It covers toasts, form errors, page
alerts and saving states in every workspace, settings included. Cooper approved it on
December 24, 2026, in place of the earlier rule that every settings error had to be a toast. Where an
older document describes one toast running from loading to a result, this page wins.

The best feedback is the change itself. A toast is for what the person cannot see, or can undo.

## Five questions

Ask in order. The first yes decides where it goes. If every answer is no, show nothing.

| | Question | Where it shows | In Expo |
| --- | --- | --- | --- |
| 1 | Can they already see that it worked? | Nowhere. If it can be undone, go to question 5. | `actionToast("Goal saved").success({ id })` |
| 2 | Is it still working? | On the button they pressed: “Saving…”. A long job shows its progress on its own page. A menu item or a swipe has no button, so after a second a toast says it. | `const id = actionToast("Saving goal…").loading()` |
| 3 | Is something in the form wrong, or did its save fail? | Under the field if one field is wrong, otherwise just above the form’s button. | `.field("Email")`, `showInvalid(…)`, or `.error({ id })` |
| 4 | Will it stay broken until they do something? | An alert on the page it affects, with the fix at the bottom right and an X at the top right. A broken connection has [its own](#when-a-connection-breaks), without an X. | `.problem({ id, action })`, then `dismissToast(id)` when it recovers |
| 5 | Can they undo it, or did it happen out of sight? | A toast. | `.undoable(…)`, `.success({ id, action })`, or `.unseen()` |

A tap that failed with no form around it is also a toast: its row has already gone back to how it
was, so nothing else would explain why.

### Worked examples

| What happened | What shows |
| --- | --- |
| A task is checked off, a message archived, a rule turned on | Toast with **Undo** |
| A profile, note or budget is saved and the page shows the new value | Nothing |
| A switch is turned on | Nothing. The switch moved |
| A page is refreshed | The pulsing mark while it runs, then nothing |
| “Save” is pressed and takes a second | The button says “Saving…” |
| The email address is malformed | “Enter a valid email address” under the email field |
| The day ends before it starts | Above Save, because two fields are involved |
| Save fails because the phone is offline | Above Save. Everything typed is still there |
| A page could not load, or shows old data because a refresh failed | Alert on the page with **Retry** |
| Mail, events or transactions stopped arriving | The connection alert, on every page that is missing something |
| An invite link is copied, a reset email is sent | Toast. Nothing on the page changed |
| Starring a message fails | Toast. The star has already gone back |
| A background autosave succeeds | Nothing |
| A background poll fails again | Nothing new. The alert is already there |
| Something consequential is about to happen | None of these. Ask first with a confirmation |

## When a connection breaks

Something the person relies on may be missing, and nothing else on the page can show that. So this is the
one alert that is loud, and the one without an X: it leaves when the connection works again.

- The API decides what is broken (`apps/api/src/connectors/connection-problems.ts`), once, for the
  notification and for every page. A sign-in that ended counts at once. Trouble that nohmi can get past by
  itself counts after three failures in a row and half an hour without a success, and before that nobody
  is told.
- `ConnectionAlert` is the only way to draw it. It is the first thing under the drawing in Mail, Calendar
  and Finances, and the first card on Today, above Decisions. Never add another notice about the same
  connection beside it, and never let a summary lie over it.
- Red with **Reconnect** when only the person can fix it. Amber with **See account** while nohmi keeps
  trying. It says what isn’t arriving, since when, and for which account.
- It stays, so it is short: one row of about 60 points, never a block or a list. With several broken
  connections it shows one, those the person can fix first, and counts the rest (“+1 more”).
- **Reconnect** opens the page that repairs that connection and starts the repair there.
- The account's own page starts with the same red or amber card and one button. Everything under it stays
  quiet: no second warning color, and nothing that looks like a button without being one.
- The iPhone gets one notification each time a connection breaks. See
  [the push contract](../engineering/external-boundary-reliability.md#ios-finance-push-delivery).

## Asking “Are you sure?”

Ask through `confirm` or `Alert` (`apps/mobile/src/components/alert.ts`), never `window.confirm`. The Mac
app's web view shows no confirmation box and answers no by itself, so the button looks dead. There,
`QuestionDialog` asks instead. Don't ask before opening the browser: the button already says so.

## How a toast looks and behaves

- **One line, as wide as its words**, 48 points high, in the opposite theme to the page so it stands
  apart. A disc with a tick or an exclamation mark says how it went. Plain news has no mark.
- **It leaves by itself.** 2.5 seconds, or 6 seconds when it has a button or reports a failure. An
  outline around the tick empties while Undo is still possible. A message waiting to send keeps 10
  seconds, because the toast is that wait. Never pass a duration to get more attention.
- **It waits for the person.** It stays while a pointer or keyboard focus is on it. With a screen
  reader on, a toast with a button stays until it is used or dismissed.
- **One place.** On a phone it rests at the left of the round button’s row and never covers that
  button. In a browser and on the Mac it is centered above the bar. It is at the same height on every
  page; only an open keyboard moves it. Never position one toast by hand.
- **Using its button ends it.** Its words are out of date once Undo is pressed.
- **One at a time.** A newer toast replaces the last. Swipe down to dismiss; there is no X.
- **Nothing essential lives only in a toast.** It is gone in seconds. A lasting problem is an alert,
  and a correction belongs in the form.
- **Look at it on both.** A browser and an iPhone lay out a toast with different engines, so a change to
  `app-toaster.tsx` that looks right in one can be unreadable in the other.

## Words

- The title stands alone: what happened, to what. “Couldn’t save this goal”, never “Something went
  wrong”. Add a description only when it changes what the person does next.
- Say only what is confirmed. “Sync started” is not “Synced”. An accepted request is not a delivered
  notification. A failed refresh after a successful write must not say that the write failed.
- When the reason helps, take it from `plainReason(error)` in `apps/mobile/src/lib/plain-reason.ts`. It
  repeats only what the API said to the person, never “Failed to fetch” or a server fault.
- Never show raw exception text, blame the person, or claim “Nothing changed” without evidence.
- Offer **Retry** only when repeating is safe, and **Undo** only when it truly reverses the change.
  After an uncertain write, say to check first; never repeat it automatically.

## Using it in Expo

`actionToast` in `apps/mobile/src/components/action-toast.ts` is the only way a screen reports what
happened, and it is not always a toast: the method says what is being reported, and that decides the
place. `scripts/check-mobile-feedback-contract.mjs` rejects any other use of `sonner-native`.

```ts
const id = actionToast("Saving goal…").loading(); // the pressed button says “Saving…”
try {
  await save();
  actionToast("Goal saved").success({ id }); // nothing shows; a screen reader hears it
} catch (error) {
  actionToast("Couldn’t save this goal").error({ id }); // above Save, or a toast without a form
}
```

- **Buttons.** The shared buttons (`Action`, `FormSave`, `FootButton`, `SettingsActionRow` and the
  others that call `usePressFeedback`) show their own work. A new button component calls it too.
  Call `loading()` before the first `await` of the press, so the button is known. Work that no shared
  button started shows nothing, so give it a visible pending state of its own.
- **Forms.** `Actions`, `FootButtons` and `FormSave` hold the message above the button. A custom
  footer wraps its buttons in `FormFeedback`. The message goes when the person types, chooses or
  presses again. If the form closes first, the message becomes a toast.
- **Fields.** The shared `Field` shows what `.field(label)` says under the field with that label.
  `showInvalid` does it for a schema error. A custom input adds `<FieldProblem label="…" />`.
- **Pages.** `Screen` and `PictureScreen` show lasting problems at the top. A page with its own
  scroll view places `<PageProblems />` itself. Reads that fail together with the same words are one
  alert, and its Retry repeats all of them. Always end a problem with `dismissToast(id)` on recovery.
- **Reads.** A failed read that no feature handles becomes a page alert with Retry through
  `createMobileQueryClient`. A feature that reports its own sets `meta: { scopedReadFeedback: true }`.
- **Pull to refresh.** The pulsing nohmi mark while it runs, nothing on success, and one toast on
  failure.

## Reads, records and drafts

- A failed read never looks like an empty collection. Keep data that was already on screen when a
  refresh fails. Remove it after 401 or 403.
- Keep drafts, filters and position through every failure and recovery.
- After an uncertain write (a timeout, a lost response), refresh the state before offering another
  try. Never replay a write that might have landed.
- For a batch, wait for every result, say what did not finish, and retry only that.
- Durable facts, such as when an account last synced, are content. They are not feedback.
- Follow the [data-page state matrix](system.md#data-page-state-and-recovery-contract).

## Blocking recovery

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

## Undo

`confirmWithUndo` in `apps/mobile/src/components/action-toast.ts` offers Undo for the time its toast
is shown, when one write restores every field the person changed.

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
- **Feedback.** Consume the action once and clear its button. Undoing shows
  nothing when it works, because the page changes back. A failed Undo is a toast under the same id.

Undo for task completion predates this helper and follows the same rules in
`apps/mobile/src/features/tasks/task-completion.ts`.

## Review rubric

A change to feedback passes only when every check that applies passes:

1. **Place:** the five questions were asked in order, and the answer matches where it shows.
2. **Quiet:** nothing repeats what the page already shows. No “saved” toast without Undo.
3. **Recovery:** the next step works, keeps the person’s work, and can still be found after a toast
   has gone. A recovered problem clears its message.
4. **Timing:** no error before someone finishes typing, no success before it is confirmed, and one
   message per incident. No feature sets its own duration.
5. **Words:** the title makes sense alone and says what to do when something must be done.
6. **Access:** buttons are at least 44 points, focus is not stolen, a screen reader hears results
   that are only visible, and nothing essential ends with a timer.
7. **Tests:** they assert where the message shows, and that no toast appears when none should.

## The older browser client

`apps/web` keeps its own `sonner` toasts until it is deleted. Do not build new features there, and do
not copy its toasts.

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
