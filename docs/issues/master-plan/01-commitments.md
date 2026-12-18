# 1. Commitments

[Master plan](README.md) · [Tasks charter](../../product/tasks-workspace-charter.md) · [Commitments page](../../design/pages/commitments.md) · [Incoming scope](sources/product.md)

**Job.** Capture a promise once, see when it matters and trust that completing it clears the right outstanding work. A new task needs only a title. Lists hold context, Projects have an end, and the Inbox stays usable with no agent.

**Assume integrated.** Tasks onboarding, an iPhone copy of open Apple Reminders, stale and Mail suggestion cards, carried reservations, daily completion, local Sunday holds, active Mac cards and checklist widgets. Keep the separate Reminder domain through migration. Reconcile human suggestions with the [shared Tasks agent](../pr-tasks-agent.md) already on main. Keep the [shared-project permissions](../../specs/friends-and-shared-projects.md).

## C1 · Capture and import

**Tasks and commitments · December 18 · In progress.** The create retry key alone reused one Task across two source accounts on `c193d15b4`. The [import service](../../../apps/api/src/task-import-service.ts) now preserves Task and occurrence IDs across reordered retries. All 10 PostgreSQL fixture tests passed on `6a027dbb7` (identical code after rebase at `0dce630c1`), including local conflicts and revoked access. Reproduce with `node_modules/.bin/vitest run --maxWorkers=1 apps/api/src/task-import-service.integration.test.ts`.

**Group B · source heads.** The original import pull request will carry these changes.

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

- [ ] Add optional subtasks or checklist items, attachments with ownership checks, energy and context, and typed links to mail, events and goals. Keep deadline and reserved time independent. A checklist toggle must not silently complete its parent.
- [ ] Keep Today first and existing List and Project invariants under Lists and Projects. Represent saved filters, Someday, board, calendar, timeline and focus as subordinate modes within the four views. Keep one canonical task. Deep-link to a filtered row and restore filter, position and focus after editing.
- [ ] Add bulk move, defer, tag, complete and restore with a selection count, exact revisions and per-item failures. Preview destructive scope, offer Undo for reversible effects and keep denied rows selected for repair.
- [ ] Test a mixed personal and shared selection, revoked attachment, deleted project, inaccessible source and simultaneous move. A former member sees neither captions nor cached content. Verify equivalent keyboard and pointer actions.

## C3 · Recurrence and reminders

**Tasks and commitments · December 18 · In progress.** The [read-only rehearsal](../../../packages/domain/src/task-occurrences.ts) preserves C1 occurrence IDs across moves, completion and reopening. It leaves unverified Reminders and ambiguous alerts untouched. After Reminder access is revoked, the rehearsal withholds a replacement for the linked Task and keeps unrelated Tasks eligible. It defers late and quiet-hour prompts to the Mac planner. All 12 cases passed at `3c3a99468` with `node_modules/.bin/vitest run --maxWorkers=1 packages/domain/src/task-occurrences.test.ts`, including [iPhone](../../../apps/mobile/src/features/notifications/plan.test.ts) and [Mac](../../../apps/desktop/macos/Tests/PersonalOsNativeTests/NativeTests.swift) identifier fixtures, revoked scopes and replay. Focused TypeScript and Biome checks passed. Live source authorization, persisted mappings, recurrence, rollback and device delivery checks remain open. No client reads or alerts changed.

- [ ] **Tasks** define stable series, occurrence and exception identities. Support calendar-based and completion-relative rules, local dates, time zones and skipped dates. Preview the next three occurrences before saving.
- [ ] Let a person edit one occurrence or the series. Default to “just this one” because series edits affect future work. Keep completed history, explicit skips and detached exceptions. Prove two completions create only one successor.
- [ ] Model a reminder as a time on a task. Share delivery mechanics with optional D2 check-in cues without manufacturing a task for a habit. Preserve standalone Reminder reads, links, scopes and IDs until migration acceptance. Map each current reminder to one proposed target or an explicit unresolved decision.
- [ ] Rehearse an additive backfill and rollback on mixed-version clients. Compare ID counts, orphan links, scheduled alerts and completion history before switching reads. Reconcile pending device alerts by occurrence to prevent duplicate reminders.
- [ ] Before physically separating shared Task and Reminder storage, prove parity of IDs, scoped reads, Trash, links, exports and writes across old and new clients. Keep a reversible mapping until the compatibility observation window closes.
- [ ] Test spring gaps, repeated fall hours, month end, travel, late completion, undo after successor edits, offline retries and two devices delivering the same prompt.

## C4 · Focus and return

- [ ] **Tasks** offer a quiet “start focus” action for the selected task. Use its estimate if known, allow an open session or work and break intervals, and preserve a manual start without a recommendation.
- [ ] Capture pause, interruption, break and actual duration independently of completion. Restore after sleep and restart, reject duplicate session closes and ask before updating a future estimate.
- [ ] Verify keyboard start and stop, reduced motion, hidden previews, an expired timer and return after a second device completes the task. A timer ending never marks the work done.
  - All 10 fake-clock cases in `packages/client-features/src/tasks/focus.test.ts` passed, including expired intervals, scoped restore, duplicate stops and both orders of local stop and remote completion. Biome and targeted TypeScript passed. Client exports, device persistence, estimate confirmation and UI acceptance remain open.

## C5 · Reservation contract

- [ ] Filter private slots before queries, sorting, pagination, counts and serialization. Compare detail, filtered lists and MCP as planner, assignee and third member before and after reassignment. Only the planner can infer the time. Require P2 confirmation before treating a timestamp as a hold.
- [ ] **Tasks** expose a revisioned reservation request with source, duration, deadline, flexibility and privacy. **Calendar** owns the block and destination in [P2](03-intelligent-planning.md#p2--protect-time). Share a stable operation ID and a link in each direction.
- [ ] Preserve local holds until a requested provider write is confirmed. On rejection restore the prior confirmed reservation. On unknown outcome show “checking calendar” and reconcile before another write.
- [ ] Move or resize with drag and keyboard. Explain the destination, busy visibility and effect on linked time. Test deletion, recurrence exceptions, disconnect after write and Undo after the provider changed.

## C6 · Evidence and collaboration

- [ ] Rehome shared Lists and dependent rows transactionally or archive independently of the departing owner. Execute real deletion on fixtures with mixed outcomes. Preserve shared IDs and history across cascades. Roll back if a successor leaves.
- [ ] Before deleting a Project owner’s account, require a named eligible successor or explicit archive for every shared Project. Test a successor who leaves mid-transfer, a sole member and a cancelled deletion. Never transfer private tasks or grant this action to an agent.
- [ ] Preview a shared Project invite on Today. Open human-only membership controls, check the eight-person cap on concurrent joins and remove expired previews. Check that accepting an invitation exposes only the selected Project and never the owner’s private Lists.
- [ ] Apply [I6–I8](05-personal-intelligence.md#i6--trace-every-action) to an imported task made recurring after import, moved into a shared project, completed by an agent and reopened by the owner. Compare original rows, exceptions, assignments, prompts and completion history in the app and export. Seed a skipped import and an unsupported close-out. Find both without exposing another member’s private work.
- [ ] After I3 reconciles onboarding, verify the existing Tasks close-out policy on imported and shared records with direct completion evidence. Record source revision, affected task, actor and reason. Do not widen existing read-only grants. Ambiguous evidence or an unresolved subtask produces “is this done?” instead.
- [ ] Write one “handled for you” entry with Undo. Recheck access and version at execution and reversal. Test a forwarded message claiming completion, duplicate reports, a reopened task and a revoked host.
- [ ] Connect the two outstanding [shared-project notifications](https://github.com/coopersully/personal-os/issues/542) to M2. Notify the current assignee or project owner on assignment or join only. Recheck membership at delivery and suppress ordinary edits and completions.
- [ ] Hand assignment eligibility and exclusions to C9. Preserve the person’s choices across a rerun. Verify an agent cannot invite, join, block or read another member’s personal records.

## C7 · Capture and plan a day

[Tasks comparisons](standalone.md#tasks) · Extend C1–C3 without adding a fifth view.

**Tasks and commitments · December 18 · In progress.** The [capture helper](../../../packages/client-features/src/tasks/capture.ts) preserves the original title and offers removable English hints for dates, duration, list and recurrence. A bare weekday suggests today or later. “Next Friday” suggests the first Friday strictly after the local day. Only “due” or “by” suggests a deadline. The Tasks module rejects stale edits, field changes and invalid corrections without resolving the hint.

At `2e4a2c748`, `node_modules/.bin/vitest run --maxWorkers=1 packages/client-features/src/tasks/capture.test.ts` passed all 15 cases through the Tasks module, including Los Angeles and Tokyo at the same instant. Duration matching uses one to four digits and a complete unit. The tests cover five minutes through 24 hours and preserve the title and later date hint after 10,000 digits. Focused TypeScript and Biome checks passed for the helper, tests and Tasks index. Client wiring, review controls, authorized list selection and separate work-day storage remain open.

- [ ] Accept a shared link or selection on iPhone and offer Mac Quick Entry over the current app. Show title and removable source preview, default to the private Inbox and restore the previous app on save or cancel. Keep title-only capture available when link access fails.
- [ ] Deduplicate a replayed share, retain an offline draft for its owner and strip sensitive preview text before a shared move. Require separate permission to open a source. Test a signed-out share, account switch and deleted message.
- [ ] Add an optional day to surface a task. Keep it independent of the hard deadline, prompt and C5 block. Parse “work on it Tuesday, due Friday” into two correctable values. Preserve undated tasks and existing deadlines during migration.
- [ ] Let people reorder today’s work, move one item to this evening and skim Upcoming by day within Lists and Projects. Support keyboard and touch defer with Undo. Show a clash if the proposed day would miss a deadline. Keep overdue work visible and leave reserved time unchanged.
- [ ] Prototype an opt-in arrival or departure cue on supported devices. Show the place before granting access, keep detection on device and offer a time cue when denied. Verify a noisy boundary, permission loss and completion elsewhere cannot create repeat alerts or expose a location to collaborators.

## C8 · Reuse a project

- [ ] Save a reusable List or Project with ordered tasks, headings, checklists and optional offsets from a chosen date. Preview the new dates and destination. Exclude completions, reservations, private links, assignees, invitations and previous reminders by default.
- [ ] Create an independent copy with new IDs in one resumable operation. Apply template edits to future copies only. Test a retry after interruption and Undo after someone edits a child. Retain edits and explain any item that cannot be removed.
- [ ] Add a “blocked by” link within a project. Reject cycles, show the reason and expose the first actionable step in the project and saved filters. Keep blocked deadlines visible. Recompute after reopening, deletion or loss of access without leaking a private title.
- [ ] Pass readiness through C9 so P4 never reserves a blocked step automatically. Let a person inspect and change the link. Verify two prerequisites finishing in opposite orders unlock the step once without completing or scheduling it.

## C9 · Tasks upkeep

[Operating rules](../../product/workspace-stewardship.md#tasks-upkeep) · Reuse the shared agent’s suggestion, close-out and weekly pick records. Apply C6 across manual, imported and shared work.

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
