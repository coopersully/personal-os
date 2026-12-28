# 1. Commitments

[Master plan](README.md) · [Tasks charter](../../product/tasks-workspace-charter.md) · [Commitments page](../../design/pages/commitments.md) · [Incoming scope](sources/product.md)

**Job.** Capture a promise once, see when it matters and trust that completing it clears the right outstanding work. A new task needs only a title. Lists hold context, Projects have an end, and the Inbox stays usable with no agent.

**Assume integrated.** Tasks onboarding, an iPhone copy of open Apple Reminders, stale and Mail suggestion cards, carried reservations, daily completion, local Sunday holds, active Mac cards and checklist widgets. Keep the separate Reminder domain through migration. Reconcile human suggestions with the [shared Tasks agent](../pr-tasks-agent.md) already on main. Keep the [shared-project permissions](../../specs/friends-and-shared-projects.md).

## C1 · Capture and import

**Tasks and commitments · December 18 · In progress.** The create retry key alone reused one Task across two source accounts on `c193d15b4`. The [import service](../../../apps/api/src/tasks/import-service.ts) now preserves Task and occurrence IDs across reordered retries. All 10 PostgreSQL fixture tests passed on `6a027dbb7` (identical code after rebase at `0dce630c1`), including local conflicts and revoked access. Reproduce with `node_modules/.bin/vitest run --maxWorkers=1 apps/api/src/task-import-service.integration.test.ts`.

**Group B · source heads.** All four landed on main through [#661](https://github.com/coopersully/personal-os/pull/661) on December 21. The remaining work below is still open.

| Source | Head | Remaining work |
| --- | --- | --- |
| C1 · [PR #662 — Resume Apple Reminders imports by account](https://github.com/coopersully/personal-os/pull/662) | `d3c5722c6` | Coordinate the migration, enforce account grants and connect the iPhone bridge. |
| C7 · [PR #678 — Keep suggested work days separate from deadlines in task capture](https://github.com/coopersully/personal-os/pull/678) | `ad717c59b` | Add client review controls, authorized List selection and work-day storage. |
| C3 · [PR #689 — Rehearse task and Reminder alert reconciliation across devices](https://github.com/coopersully/personal-os/pull/689) | `18c90c8f8` | Authorize source reads, persist occurrence mappings and verify device delivery. |
| C4 · [PR #690 — Track focus intervals without completing tasks](https://github.com/coopersully/personal-os/pull/690) | `587c8fe46` | Connect client controls and device storage, confirm estimate updates and verify accessibility. |

**Local verification.** All 38 tests passed in one run (10 focus, 15 capture, 12 occurrence and one [C1/C3/C4 PostgreSQL probe](../../../integration/workspace-agent/task-import-occurrences.integration.test.ts)). Focused TypeScript and Biome checks passed on those four test files and their four modules.

```sh
node_modules/.bin/vitest run --maxWorkers=1 integration/workspace-agent/task-import-occurrences.integration.test.ts packages/client-features/src/tasks/focus.test.ts packages/client-features/src/tasks/capture.test.ts packages/domain/src/task-occurrences.test.ts
```

The same source key in two accounts produced distinct Task and occurrence IDs. After interruption, the focus session rejected a different Task and a switched account. The original owner resumed it. Expiry left the Task open with its revision and deadline unchanged. After a separate deadline edit, the probe reread both stored bindings, confirmed they matched the originals and passed the fresh rows to C3. Only the edited Task’s alert needed replacement.

The Task service checked the recipient and denied another user’s read. The fixture supplied source grants, device eligibility and pending iPhone alerts. Focus restoration used a serialized snapshot. Device persistence and native delivery remain unverified.

**Before enabling imports**, Tasks must replace the fixture with a coordinated Drizzle migration after Finance facts, F8 and F3. Connect F8/I1 access checks and I6 receipts, then wire the API and iPhone bridge with account and source versions. Disable and drain the old onboarding copier before switching. Repeat the interruption and replay checks on device.

- [ ] Persist source version, canonical task ID and per-run outcome beyond the create retry window. Interrupt and resume with identical titles across accounts and a conflicting local edit. The Apple copy imports open work only. Add recurrence explicitly afterward and keep existing Reminders working until parity.
- [ ] Test “call Lee next Friday” in two time zones. Save before resolving ambiguity and let the person remove an interpretation. Change the source after initial copy. Verify no background mirroring and show the difference only on deliberate re-import.
- [ ] **Tasks** extend quick capture on phone, desktop and keyboard. Accept a plain title immediately. Underline parsed dates, list, duration and recurrence for correction before saving. For “call Sam Friday” show the actual local date and allow removing the interpretation.
- [ ] Add an import preview showing source, account, included lists, unsupported fields and counts for new, unchanged and conflicting items. Start with the existing Reminders copy. Keep a source link, durable import run, cursor and per-item outcome.
- [ ] Scope identity to owner, provider, account and external ID. Use bounded fingerprints to flag uncertain matches for review. Rate-limit deliberate re-imports, resume after interruption and never overwrite local edits or propagate remote deletion silently.
- [ ] Exercise the task classification examples against a labelled corpus, including ambiguous dates and proposed observations. Track false conversions separately from unanswered questions.
- [ ] Test replay after partial success, same title across two accounts, revoked access during import and an edited source against an edited local task. Show “keep my version” first for conflicts. Preserve the original row ID and source history.

## C2 · Complete the task editor and views

**Web batch recovery · Tasks and commitments · December 18.** Four probes failed on
`6455c5361`, including a revoked title in both the row and recovery after refresh failed.
On `11347d3e5` four more probes exposed sibling rows and writes after access loss, missing
feedback after a view change and a lost response reported as unchanged. On `ff0cde1f0`
late off-page reads still exposed sibling details after access loss. All 70
[action](../../../apps/web/src/features/tasks/workspace-actions.test.ts) and
[workspace](../../../apps/web/src/features/tasks/workspace-page.test.tsx) checks passed on
`f4b4c4206`, with zero TypeScript diagnostics in the four changed files. A Project denial
cancelled pending detail reads. Failed refreshes left no sibling in the cache, editor or
preview. A mixed batch kept an authorized conflict selected,
skipped denied siblings and stopped after session replacement. Switching views showed only
counts. A lost reply followed by an offline refresh required a fresh read before another
write. The read confirmed completion without repeating the original change.
The [browser recovery check](../../../e2e/workspace-feedback-recovery.spec.ts) passed
in desktop and mobile Chromium after integrating `e13cae99f`. Two simulated 503 responses
left both writes unconfirmed. A fresh workspace read returned both rows unchecked,
with no repeated writes or layout shift.
Other surfaces and caches, live membership changes, bulk move, defer, tag and Undo remain open.

- [ ] Add optional subtasks or checklist items, attachments with ownership checks, energy and context, and typed links to mail, events and goals. Keep deadline and reserved time independent. A checklist toggle must not silently complete its parent.
- [ ] Keep Today first and existing List and Project invariants under Lists and Projects. Represent saved filters, Someday, board, calendar, timeline and focus as subordinate modes within the four views. Keep one canonical task. Deep-link to a filtered row and restore filter, position and focus after editing.
- [ ] Add bulk move, defer, tag, complete and restore with a selection count, exact revisions and per-item failures. Preview destructive scope, offer Undo for reversible effects and keep denied rows selected for repair.
- [ ] Test a mixed personal and shared selection, revoked attachment, deleted project, inaccessible source and simultaneous move. A former member sees neither captions nor cached content. Verify equivalent keyboard and pointer actions.

## C3 · Recurrence and reminders

**Tasks and commitments · December 18 · In progress.** The [read-only rehearsal](../../../packages/domain/src/task-occurrences.ts) preserves C1 occurrence IDs across moves, completion and reopening. It leaves unverified Reminders and ambiguous alerts untouched. After Reminder access is revoked, the rehearsal withholds a replacement for the linked Task and keeps unrelated Tasks eligible. It defers late and quiet-hour prompts to the Mac planner. All 12 cases passed at `3c3a99468` with `node_modules/.bin/vitest run --maxWorkers=1 packages/domain/src/task-occurrences.test.ts`, including [iPhone](../../../apps/mobile/src/features/notifications/plan.test.ts) and [Mac](../../../apps/desktop/macos/Tests/PersonalOsNativeTests/NativeTests.swift) identifier fixtures, revoked scopes and replay. Focused TypeScript and Biome checks passed. Live source authorization, persisted mappings, recurrence, rollback and device delivery checks remain open. No client reads or alerts changed.

**Repeat rules · December 21.** The [rule model](../../../packages/domain/src/task-recurrence.ts)
covers calendar repeats (daily, weekly on chosen weekdays, monthly, yearly, every N) and repeats
counted from completion, in local dates and an IANA time zone, with skipped dates and an end date.
Each occurrence is identified by the local date it was planned for. A monthly calendar repeat on
the 31st lands on each month's last day without drifting (a completion repeat counts from each
completion date instead), and a timed repeat keeps one occurrence a day
across the spring gap and the repeated fall hour. `previewTaskRecurrence` returns the next three
from today. Ten cases pass in `packages/domain/src/task-recurrence.test.ts`. Nothing stores or
shows a rule yet; storage, the editor preview and successor creation come next.

**Stored repeats · December 21.** Migration `0246_task_recurrence` stores the rule, the series
(the first Task's ID) and each occurrence's planned date. Completing a repeating Task adds the next
occurrence in the same transaction, guarded by a unique index on owner, series and date, so
completing, reopening and completing again adds nothing new. The task editor's **Repeat** choice
(every day, week, month or year, or days or weeks after done, every N) shows the next three dates
before saving; a rule an agent set with weekdays or an end date shows as Custom and is kept.

**One occurrence or the series · December 22.** Migration `0247_task_series_content` keeps the
series' own title, notes, deadline time, priority, tags, estimate and reason while one occurrence
differs. Once those details change on a repeating Task, the editor asks what to **Apply edits to** and starts
on **Just this one**. The API and `update_task` take the same `applyTo`, also defaulting to
one occurrence. A new work day or reserved time never reaches later ones, and a changed repeat rule
always does. **Skip this one** (`POST /v1/tasks/{id}/skip`, `skip_task_occurrence`) cancels the
occurrence, records its date in the rule's skipped dates and adds the next. Reopening it undoes the
skip and takes back the next one unless someone already changed it. `task-recurrence.integration.test.ts`
covers each case on PostgreSQL. Moving one occurrence to another List still carries forward.

- [ ] **Tasks** define stable series, occurrence and exception identities. Support calendar-based and completion-relative rules, local dates, time zones and skipped dates. Preview the next three occurrences before saving.
- [x] Let a person edit one occurrence or the series. Default to “just this one” because series edits affect future work. Keep completed history, explicit skips and detached exceptions. Prove two completions create only one successor.
- [ ] Model a reminder as a time on a task. Share delivery mechanics with optional D2 check-in cues without manufacturing a task for a habit. Preserve standalone Reminder reads, links, scopes and IDs until migration acceptance. Map each current reminder to one proposed target or an explicit unresolved decision.
- [ ] Rehearse an additive backfill and rollback on mixed-version clients. Compare ID counts, orphan links, scheduled alerts and completion history before switching reads. Reconcile pending device alerts by occurrence to prevent duplicate reminders.
- [ ] Before physically separating shared Task and Reminder storage, prove parity of IDs, scoped reads, Trash, links, exports and writes across old and new clients. Keep a reversible mapping until the compatibility observation window closes.
- [ ] Test spring gaps, repeated fall hours, month end, travel, late completion, undo after successor edits, offline retries and two devices delivering the same prompt.

## C4 · Focus and return

**Tasks and commitments · December 21 · In progress.** The task editor's Record actions offer
**Start focus** for an open task. The person picks their estimate (listed first when set), 25 minutes
with 5-minute breaks, or no timer. The [focus hook](../../../apps/mobile/src/features/tasks/task-focus.ts)
stores one snapshot of IDs and transition times per account on the device (Secure Store, or
`localStorage` on web) and recomputes the clock from it, so a session survives sleep and restart.
Stop never completes the task. A second Stop changes nothing. Completion on another device ends the
session with one Sonner notice. When the worked minutes differ from the estimate, the Focus ended
toast offers **Set estimate to N min**, which writes against the task revision the person saw and
reports a conflict instead of overwriting. Nine tests cover this in `task-focus.test.tsx` and
`editors.test.tsx`. Still open: keyboard and reduced-motion checks on device, the Mac menu, and
the Today entry point.

- [x] **Tasks** offer a quiet “start focus” action for the selected task. Use its estimate if known, allow an open session or work and break intervals, and preserve a manual start without a recommendation.
- [x] Capture pause, interruption, break and actual duration independently of completion. Restore after sleep and restart, reject duplicate session closes and ask before updating a future estimate.
- [ ] Verify keyboard start and stop, reduced motion, hidden previews, an expired timer and return after a second device completes the task. A timer ending never marks the work done.
  - All 10 fake-clock cases in `packages/client-features/src/tasks/focus.test.ts` passed, including expired intervals, scoped restore, duplicate stops and both orders of local stop and remote completion. Biome and targeted TypeScript passed. Client exports, device persistence, estimate confirmation and UI acceptance remain open.

## C5 · Reservation contract

**Shared scheduling remains off.** The [decision routes](../../../apps/api/src/routes/schedule-proposals.ts)
withhold a Project’s choices while it has active members and exclude choices created before
the last recorded departure. A fresh personal choice can follow that departure. When a
Task moves, a stale response omits the old reservation and uses UTC. Task Undo now requires
the exact revision produced by acceptance and reopens the proposal in the same transaction.
The [route tests](../../../apps/api/src/routes/schedule-proposals.integration.test.ts)
reproduced four failures on `28b45075d`. All 15 tests across schedule proposals, deferrals
and workspace decisions passed after the change, including a late failure racing Undo.
Shared choices still need paired Calendar and Today revision checks and assignee authorization.

**Tasks · December 18.** Before the rebase onto `6455c5361`, a third member’s exact-time
query exposed the assignee’s slot. After the fix, 42 API and [MCP](../../../integration/workspace-agent/tasks.integration.test.ts)
tests passed. The expanded [sharing suite](../../../apps/api/src/tasks/sharing-service.integration.test.ts)
then passed all 15 tests, including detachment and re-entry. At `e6bc3a00b`, the mobile
editor suite passed 60 tests and the web dialog lifecycle suite passed 9. After narrowing
the MCP response, targeted TypeScript and the private slot regression passed. A later
26-test API and MCP run covered private time zones, shared deadlines, assignment changes,
detachment, audit entries and the stale-task card and channel. A follow-up passed 22
selected tests, including membership loss during a create or retry, a private move
before replay, and reschedule Undo. The focused MCP retest also hid a legacy declined
card’s time zone from history and replay. All 23 sharing and MCP tests then passed,
including legacy creation retries, rejection of both older cursor formats and clearing
dates without handing control of the private zone to another member.
Set a Project task’s first deadline directly in Tasks when another person plans it or
the planner has a private time zone. Older pending cards for these cases expire.

**Personal Task compatibility.** At `19b89dfbe`, clearing both dates also erased a
personal Task’s time zone when omitted or explicitly replaced. The original
[public API assertion](../../../apps/api/src/app.integration.test.ts) and two new cases
reproduced the failure. After limiting private-zone cleanup to Project Tasks, all four
selected API and 26 sharing tests passed. Fresh reads confirmed that omitting the zone
keeps it, null clears it and a new zone replaces it. Clearing both Project dates removed
the zone even when the request supplied a replacement.

**Combined Tasks changes**

| Source | Behavior | Verification |
| --- | --- | --- |
| [C9](#c9--tasks-upkeep) `b1b035f0c` | [Weekly eligibility](../../../apps/api/src/tasks/eligibility.ts) withdraws reassigned picks. | [Tasks agent and MCP](../../../integration/workspace-agent/tasks-agent.integration.test.ts) |
| C5 `72e279937` through `2961f57ed` | [Task reads and edits](../../../apps/api/src/tasks/service.ts) protect the planner’s private time. | [Shared Task tests](../../../apps/api/src/tasks/sharing-service.integration.test.ts) |
| C5 editors `3d9d555bf` carried as `b5289a0be` | Confirm a move that releases another person’s assignment separately from saving the draft. | [Mobile editor](../../../apps/mobile/src/features/tasks/editors.test.tsx) and [web dialog](../../../apps/web/src/features/tasks/task-dialog.lifecycle.test.tsx) |
| C5 and C9 `cb918e164` | Recheck the original owner’s pick and both planners’ Task reads after reassignment. | [Weekly pick test](../../../integration/workspace-agent/tasks-agent.integration.test.ts) from `ae6a66a41` with MCP response checks from `1c3abe055` |
| [C6](#c6--evidence-and-collaboration) `d9c301747` | [Project invitations](../../../apps/api/src/tasks/sharing-service.ts) recheck access and capacity during joins. | [Concurrent invitations](../../../apps/api/src/tasks/sharing-service.edges.integration.test.ts) |
| [C6](#c6--evidence-and-collaboration) `9e20c045b` | [Completion checks](../../../apps/api/src/tasks/agent-service.ts) reject elapsed events, manual reopens and ineligible assignments. | [Close-outs and Undo](../../../integration/workspace-agent/tasks-agent.integration.test.ts) |
| [C8](#c8--reuse-a-project) `4b1efb322` | [Prerequisite evaluation](../../../apps/api/src/tasks/dependencies.ts) uses a viewer’s Project snapshot. | [Dependency fixtures](../../../apps/api/src/tasks/dependencies.test.ts) |
| [C2](#c2--complete-the-task-editor-and-views) `26a1f4722` | [Web batch recovery](../../../apps/web/src/features/tasks/workspace-actions.ts) drops inaccessible rows after access loss. | [Workspace tests](../../../apps/web/src/features/tasks/workspace-page.test.tsx) |

The original move could release an assignment and reservation before a separate update
failed. Both editors now retain the draft when Save fails after a confirmed move. The
71 editor tests, TypeScript and Biome passed on `3d9d555bf`. All four editor and test
files match that revision byte for byte.

On the access branch (`f50b79e51`), all 35 selected PostgreSQL and MCP tests passed
together. Reassignment withdrew the weekly pick and hid the new planner’s time. Seven membership races covered
completion, editing, trash, restore and assignment. A removal that committed first
prevented both the Task write and its audit entry. When assignment committed first,
removal cleared it.

The completion branch (`975b6ae7a`) includes `8c5616dfa`, which checks prerequisites
under the Task lock when a reader is configured and binds replay to the original live
host. Weekly planning and completion have separate checks. Neither has a live
prerequisite reader.

Audit older detached assignments before recovery. [C8](#c8--reuse-a-project) still needs
to supply live prerequisite revisions. Only [Calendar P2](03-intelligent-planning.md#p2--protect-time)
can confirm a hold.

**Calendar and Today handoff.** While holding the source Task lock, require
[`receivesDueAlert(viewerId)`](../../../apps/api/src/tasks/sharing-access.ts), `kind = 'task'`
and `deletedAt IS NULL`. Pending decisions require an open task at the expected revision.
For Undo of an accepted decision, recheck the current audience and the revision produced
by acceptance. Today `5b9e7f288` uses
`receivesDueAlert` and `sharedProjectOwner(..., "share")`. Calendar `15c00a341` and
`f650b2f87` align with these checks. Keep live decisions disabled until Calendar and
Today verify this path together through [M3](04-communication.md#m3--one-decision-inbox).

- [ ] Filter private slots before queries, sorting, pagination, counts and serialization. Compare detail, filtered lists and MCP as planner, assignee and third member before and after reassignment. Only the planner can infer the time. Require P2 confirmation before treating a timestamp as a hold.
- [ ] **Tasks** expose a revisioned reservation request with source, duration, deadline, flexibility and privacy. **Calendar** owns the block and destination in [P2](03-intelligent-planning.md#p2--protect-time). Share a stable operation ID and a link in each direction.
- [ ] Preserve local holds until a requested provider write is confirmed. On rejection restore the prior confirmed reservation. On unknown outcome show “checking calendar” and reconcile before another write.
- [ ] Move or resize with drag and keyboard. Explain the destination, busy visibility and effect on linked time. Test deletion, recurrence exceptions, disconnect after write and Undo after the provider changed.

## C6 · Evidence and collaboration

**Close-outs · Tasks and commitments · December 18.** On `6455c5361` the agent closed a task
when its event ended and closed unassigned shared work. On `efb2e463d` fresh Mail evidence
still closed tasks reopened manually by the owner or a member without an agent receipt.
All 20 focused checks passed on `8d4b60d73`. [MCP and PostgreSQL tests](../../../integration/workspace-agent/tasks-agent.integration.test.ts)
showed refusals left the task, completion audit, receipts and channel unchanged, including
after reassignment. A manual reopen without an agent receipt depends on the retained audit
event. Historical Calendar receipts still replay and support Undo. Matching Mail and Reminder
evidence to the exact action and occurrence, checking unresolved steps and verifying imported
work after I3 remain open.

**Local dependency handoff · Tasks.** `4e887f02d` combines C6 `9e20c045b` with C8
`4b1efb322`. For a Project task, a configured reader must lock the current steps and supply
the reviewed revision for this task, viewer and evidence. The agent checks the live host,
owner, assignment and evidence under the task lock before reading any steps. Personal tasks
outside a Project keep the existing checks. The app has no dependency reader yet.

On `8c5616dfa`, five existing close-out checks passed. The new [locked prerequisite
check](../../../integration/workspace-agent/tasks-agent.integration.test.ts) passed on rerun
after correcting its Undo assertion. Blocked, reopened, stale and unavailable steps left the
task, audit, receipt and channel unchanged. One authorized completion replayed on the original
live host. A different host and the revoked registration could not replay it. Human Undo worked.

After combining the branches at `2f319a151`, the service now holds the Mail message
and thread or completed Reminder through prerequisite review and commit. In two-connection
tests, a concurrent edit could not lock that evidence during review. When trashing the
thread or reopening the Reminder won first, completion waited and then stopped before
review, with no Task change, audit entry, receipt or channel post. All 19 Tasks agent
integration tests, five dependency tests and seven membership races passed together.

- [ ] Rehome shared Lists and dependent rows transactionally or archive independently of the departing owner. Execute real deletion on fixtures with mixed outcomes. Preserve shared IDs and history across cascades. Roll back if a successor leaves.
- [ ] Before deleting a Project owner’s account, require a named eligible successor or explicit archive for every shared Project. Test a successor who leaves mid-transfer, a sole member and a cancelled deletion. Never transfer private tasks or grant this action to an agent.
- [ ] Preview a shared Project invite on Today. Open human-only membership controls, check the eight-person cap on concurrent joins and remove expired previews. Check that accepting an invitation exposes only the selected Project and never the owner’s private Lists.
  - Both sharing API suites passed (33 tests). PostgreSQL fixtures in `sharing-service.edges.integration.test.ts` verify one winner for the eighth place, expiry, blocking, unblock and competing responses. Link IDs alone cannot grant access. Archiving or deleting the parent List stops pending joins and creation for both invite types and hides previews, as does closing or archiving the Project. Today controls and private List isolation still need acceptance checks.
- [ ] Apply [I6–I8](05-personal-intelligence.md#i6--trace-every-action) to an imported task made recurring after import, moved into a shared project, completed by an agent and reopened by the owner. Compare original rows, exceptions, assignments, prompts and completion history in the app and export. Seed a skipped import and an unsupported close-out. Find both without exposing another member’s private work.
- [ ] After I3 reconciles onboarding, verify the existing Tasks close-out policy on imported and shared records with direct completion evidence. Record source revision, affected task, actor and reason. Do not widen existing read-only grants. Ambiguous evidence or an unresolved subtask produces “is this done?” instead.
- [ ] Write one “handled for you” entry with Undo. Recheck access and version at execution and reversal. Test a forwarded message claiming completion, duplicate reports, a reopened task and a revoked host.
- [ ] Connect the two outstanding [shared-project notifications](https://github.com/coopersully/personal-os/issues/542) to M2. Notify the current assignee or project owner on assignment or join only. Recheck membership at delivery and suppress ordinary edits and completions.
- [ ] Hand assignment eligibility and exclusions to C9. Preserve the person’s choices across a rerun. Verify an agent cannot invite, join, block or read another member’s personal records.

## C7 · Capture and plan a day

[Tasks comparisons](standalone.md#tasks) · Extend C1–C3 without adding a fifth view.

**Tasks and commitments · December 18 · In progress.** The [capture helper](../../../packages/client-features/src/tasks/capture.ts) preserves the original title and offers removable English hints for dates, duration, list and recurrence. A bare weekday suggests today or later. “Next Friday” suggests the first Friday strictly after the local day. Only “due” or “by” suggests a deadline. The Tasks module rejects stale edits, field changes and invalid corrections without resolving the hint.

At `2e4a2c748`, `node_modules/.bin/vitest run --maxWorkers=1 packages/client-features/src/tasks/capture.test.ts` passed all 15 cases through the Tasks module, including Los Angeles and Tokyo at the same instant. Duration matching uses one to four digits and a complete unit. The tests cover five minutes through 24 hours and preserve the title and later date hint after 10,000 digits. Focused TypeScript and Biome checks passed for the helper, tests and Tasks index. Client wiring, review controls, authorized list selection and separate work-day storage remain open.

**Tasks and commitments · December 21 · Capture review.** A new Task's editor reads its title with
the capture helper and lists what it found under **From your title**: a work day, a deadline (the
end of that local day), a length, or an active List the person already has. Each row is a yes or
no. **Use** fills the field and removes those words from the title. **Not this** dismisses that
reading while the same words remain. Saving with rows still open keeps the title as typed. Repeat
rules are not offered until repeating Tasks have storage. A typed List name never creates or reveals
a List. Covered by `capture-review.test.ts` (two time zones, List authority, dismissal, title
cleanup) and two editor tests. Desktop and keyboard capture, the Mac Quick Entry window and the
underline treatment in the title remain open.

**Tasks and commitments · December 21 · Work day stored.** Migration `0244_task_work_day` adds a
nullable `reminders.task_work_day` date. `workDay` (YYYY-MM-DD) is on the Task, the create and
update inputs, OpenAPI and the `create_task`/`update_task` MCP tools. Like reserved time it belongs
to the planner: only they read or set it, and assignment or detachment clears it. Today's default
view shows a Task from its work day on, rolled over quietly, between reserved work and due-only work.
Upcoming groups it under that day. The deadline is never changed and overdue still only means a
missed deadline. Existing rows keep a null work day, so undated Tasks and deadlines are unchanged.
The task editor shows a **Work day** field to the planner and sends it only when changed. Today's
cursor version is now 4, so a cursor from before the change is rejected and the client reloads.
PostgreSQL checks cover Today, Upcoming, overdue, planner-only writes and reads, and clearing on
reassignment. Still open: the capture review controls that turn “work on it Tuesday, due Friday”
into both fields, the deadline clash notice, and evening and Upcoming-by-day moves.

- [ ] Accept a shared link or selection on iPhone and offer Mac Quick Entry over the current app. Show title and removable source preview, default to the private Inbox and restore the previous app on save or cancel. Keep title-only capture available when link access fails.
- [ ] Deduplicate a replayed share, retain an offline draft for its owner and strip sensitive preview text before a shared move. Require separate permission to open a source. Test a signed-out share, account switch and deleted message.
- [ ] Add an optional day to surface a task. Keep it independent of the hard deadline, prompt and C5 block. Parse “work on it Tuesday, due Friday” into two correctable values. Preserve undated tasks and existing deadlines during migration.
- [ ] Let people reorder today’s work, move one item to this evening and skim Upcoming by day within Lists and Projects. Support keyboard and touch defer with Undo. Show a clash if the proposed day would miss a deadline. Keep overdue work visible and leave reserved time unchanged.
- [ ] Prototype an opt-in arrival or departure cue on supported devices. Show the place before granting access, keep detection on device and offer a time cue when denied. Verify a noisy boundary, permission loss and completion elsewhere cannot create repeat alerts or expose a location to collaborators.

## C8 · Reuse a project

**Tasks · December 18.** Five [dependency tests](../../../apps/api/src/tasks/dependencies.test.ts)
passed locally on fixtures based on `6455c5361`, including opposite completion orders,
reopening and lost access. Run `pnpm exec vitest run --maxWorkers=1 apps/api/src/task-dependencies.test.ts`.
The C9 read fixture assumes a Project-wide sequence for changes to links, state and access.
It returns no reservation candidates until Tasks persists and locks those revisions.

**Local completion integration · Tasks.** [C6](#c6--evidence-and-collaboration) reuses
`evaluateTaskDependencies` from `4b1efb322` for completion. The fixture locks task rows but simulates prerequisite
links, permissions and the Project change sequence. Persistent links, access checks, revision
tracking, review storage and production wiring remain open.

**Project templates · Tasks four views owner · December 22.** Migration 0265 adds `task_templates`
and `task_template_copies`. A person saves a Project from its details, starts a new Project from a
template, picks the List and the start or finish date, and sees every due date before creating it.
A copy is one transaction with its own ID, so a retry after an interruption returns the same
Project. Undo removes only untouched tasks and says how many it kept. Template edits reach future
copies only. [PostgreSQL tests](../../../apps/api/src/routes/task-templates.integration.test.ts)
cover the retry, a daylight saving change, concurrent copies and Undo after an edit.
[Screen tests](../../../apps/mobile/src/features/tasks/templates.test.tsx) cover the preview,
retry and Undo. Still open: reusable Lists, headings and checklists (Tasks has neither yet),
editing a template's task text in the app, and carrying a repeat.

- [ ] Save a reusable List or Project with ordered tasks, headings, checklists and optional offsets from a chosen date. Preview the new dates and destination. Exclude completions, reservations, private links, assignees, invitations and previous reminders by default.
- [ ] Create an independent copy with new IDs in one resumable operation. Apply template edits to future copies only. Test a retry after interruption and Undo after someone edits a child. Retain edits and explain any item that cannot be removed.
- [ ] Add a “blocked by” link within a project. Reject cycles, show the reason and expose the first actionable step in the project and saved filters. Keep blocked deadlines visible. Recompute after reopening, deletion or loss of access without leaking a private title.
- [ ] Pass readiness through C9 so P4 never reserves a blocked step automatically. Let a person inspect and change the link. Verify two prerequisites finishing in opposite orders unlock the step once without completing or scheduling it.

## C9 · Tasks upkeep

[Operating rules](../../product/workspace-stewardship.md#tasks-upkeep) · Reuse the shared agent’s suggestion, close-out and weekly pick records. Apply C6 across manual, imported and shared work.

**Weekly picks · Tasks and commitments · December 18.** Calendar received three picks on
`c193d15b4`, including reserved and reassigned work. Five focused [PostgreSQL and MCP tests](../../../integration/workspace-agent/tasks-agent.integration.test.ts)
passed on `ca42519bb` (same changes rebased as `e5fa967c2`). Only the eligible pick remained.
Revocation, a reopened prerequisite and a concurrent decline blocked the affected pick.
Automatic holds remain off until C8 supplies live prerequisite revisions and P2 locks the task
before creating proposals and runs `checkWeekPick` inside the hold transaction.

- [ ] Use the existing Tasks agent items for suggestions and week picks. Preserve old links and answered states. Pass P4 an explicit week, pick and task revisions, C6 permissions, C8 readiness and unknown estimates. Reopen a prerequisite after preview and reject that reservation without disturbing the others.
- [ ] Under the accepted workspace default, organize and merge verified duplicates reversibly. Preserve source links and show Undo. Require proof before closing work, a preview for uncertain matches and the person’s choice before cancellation or any deadline change.
- [ ] Supply P9 with the actual deadline, chosen work day, duration and reservation as distinct inputs. For one task with a reminder, a clash and a due date, show the next useful action once. Restore the task after a move if completion is still due. A later reminder cannot displace an earlier hard cutoff.
- [ ] Confirm eligible lists, source permissions, reminder handling and available suggestion capacity. Match new promises to existing tasks and prior answers by source, owner and obligation. A message that only asks for a reply belongs to Mail.
- [ ] Show the proposed task, due date and source before creation. Consolidate related evidence into one suggestion. Preserve distinct steps in the preview. Never let an agent accept its own card. On a revised deadline show the delta on the existing task.
- [ ] Check completion evidence against the requested outcome, current assignee, open steps, occurrence and latest revision. Replace the elapsed-event success expectation. Compare a submitted form receipt with an invitation, a recent unrelated message, an ended block and a reassigned task. Require direct proof for autonomous close-out, preserve Undo and never reclose a manually reopened task.
- [ ] Keep ordinary rollover, due reminders and unblocked work on the list. Distinguish Keep, Someday, deadline change and cancellation. Preserve the meaning of older cards on migration. On the legacy “keep this active?” card, label No as “Move to Someday” and offer Undo. Rejecting a proposed move leaves the task in place. Neither answer cancels or deletes it. Honor cooldowns and suppress repeats across runs.
- [ ] Exclude completed, blocked, declined and already reserved work from new time requests. Supply ranked eligible picks and reasons to P4. If a task becomes ineligible, withdraw its unaccepted proposal without silently changing existing holds.

## Acceptance journey

- [ ] Import a task, receive the same promise by email, then receive direct proof of completion. Expect no duplicate suggestion, one authorized close-out and one receipt. Reopen manually. Replaying the evidence leaves it open and preserves its deadline.
- [ ] Capture a travel link without leaving the source flow. Reuse a packing project twice. Move the second trip’s packing to tonight while keeping Friday’s cutoff, the first trip and Calendar unchanged. Complete a prerequisite offline and confirm the next step appears once.
- [ ] Import twice, attach a source, reserve time, edit a single repetition and complete it from a widget. Confirm one history entry, one next occurrence and no stale alert. Undo from another device while offline, reconnect and resolve a version conflict without losing either edit.
- [ ] Repeat without agent access. The same capture, organization, scheduling and completion operations still work. Verify with [shared gates](README.md#how-to-close-a-slice).
