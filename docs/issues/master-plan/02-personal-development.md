# 2. Personal development

[Master plan](README.md) · [Task and tracking ontology](../../implementation/specs/2026-08-12-tasks-tracking-ontology-classification-design.md) · [Ledger design](../../implementation/specs/2026-08-12-tasks-and-tracking-ledger-design.md) · [Incoming decision](sources/product.md)

**Job.** Understand why today's work matters, record a check-in with one tap and see progress without maintaining another dashboard. Keep Tasks as the home. A task is finite, an observation records what happened, a habit describes a desired pattern and a goal evaluates progress.

**Assume integrated.** The merged [Tasks direction](../../knowledge/workspaces/tasks.md) establishes the four views. Habits and Goals still need UI acceptance. Preserve the existing simple goals, motives, Finance goals, chart answers and weekly snapshots as migration inputs. Never turn a remembered preference into a scheduled commitment.

## D1 · One goal and its next action

**Owner:** Goals mapping. Read-only owner-scoped Finance adapter and receipt-backed snapshot
transforms preserve Finance IDs, budget/Knowledge links and money values without name merges.
Canonical Goal projections omit amounts; removed records and identity conflicts fail closed.
`finance-mapping.test.ts` and `finance-mapping-reader.test.ts`: eight passed, including exact
owner-column SQL predicates, retry, rollback, owner denial and removed-record shortcuts.
Focused strict optional/indexed-access TypeScript and native Biome checks passed.
Remaining: durable associations/receipts, transactional migration and rollback, archive semantics,
Finance-authorized service wiring and full candidate/release verification. This slice performs no
persistent migration and does not complete D1.

**Goals view · Tasks four views owner · December 22.** Migration 0249 adds horizon, priority,
measure and review cadence to `goals`, and `goal_links` with one owner-checked foreign key per kind
of record. The Expo Tasks workspace gains a Goals page: each goal with its linked projects, habits
and tasks, unlinked Finance goals under "Also in Finances", an unmeasured direction by default, and
one goal line under a related task. Existing goals keep their IDs, dates and progress.
`goals.integration.test.ts` covers measures, retries, parent loops (two at once), trash and restore,
scope and private-habit denial and cross-owner denial; `goals.test.tsx` covers the screens.
Remaining: one canonical ID shared with Finance goals, offers from repeated observations, a review
prompt from the cadence, and retiring the Settings goal editor.

- [x] **Tasks · Parent goals.** Apply the [Undo rule](../../design/feedback.md#undo) when replacing or disconnecting a parent. Unlinking the new parent cannot restore the old one, and reconnecting a parent can replace a newer choice. Both unsafe actions reproduced in `goals.test.tsx`. All 41 focused Goals, task action and feedback tests passed after the fix, including Undo in both directions for projects.
- [ ] The Tasks delivery owner verifies the parent goal change in CI and checks release evidence.
- [ ] Map owner-scoped Finance goal records and allocations to canonical Goal IDs. Dry-run, migrate twice and roll back with two same-name goals. Reconcile budgets, balances, evidence and Knowledge links without name-based merging.
- [ ] Offer a goal or habit only from repeated observations or a stated priority. Show why, support decline and verify no record exists until accepted. Changing a target requires a separate approval during review.
- [ ] **Tasks** add Habits and Goals alongside Today and Lists and Projects. Keep the day first. Extend a goal with horizon, status, priority, measure, baseline, target, unit and optional review cadence. Link parent goals, projects, tasks, trackers and motives by typed reference. Prevent cycles and preserve source permissions.
- [ ] Start with “what would you like to change?” Offer a measurable target when known. Let the person save an unmeasured direction. Show one optional goal line under a related task and open its progress and supporting records on demand.
- [ ] Support several legitimate contributions without double-counting one completed action. Keep an immediate reason on the task. Use one Goal ID across Tasks and Finances. Finances owns the authorized money projection. Restrict balances to users and hosts with Finance access. Editing the goal never changes a budget.
- [ ] Dry-run migration of existing goals and motives. Preserve IDs, dates, history and links. Surface uncertain matches for review. Compare totals, reopen archived examples and restore the old view before retiring any read path.

## D2 · Observations and check-ins

**Adapter evidence — Tasks owner.** The unregistered observation adapter preserves one owner/occurrence/step binding, explicit timer/direct links, source revisions and authoritative tracker grants; erasure and erased-source replay honor the stricter current or historical sensitivity, and replay/link targets must retain their original tracker binding. Authoritative tracker metadata now requires `historicalSensitive`; missing metadata and unmigrated private history remain restricted independently of whether observations exist. Authorized reads detach source references, return no numeric total for text/yes-no, and suppress erased replicas before search/history/totals. Divergent source forks fail closed; duplicate validation cannot disclose denied trackers. Focused tests cover the `0, 18, 15, 15, 0, 0` replay, old-request retries after correction, sensitive tracker denial, permission-filtered history and content-free erasure markers. Remaining: owner-locked durable storage, verified I1 context, chart/API/MCP wiring, Undo, Trash/restore, export and cross-device integration acceptance.

**Durable storage — Habits and goals owner.** Migration 0245 adds owner-scoped `tracker_definitions` (kind, unit and privacy enforced by checks; archive keeps history readable) and `observation_records` bound to a same-owner tracker by composite foreign key. `observation-store.ts` applies the adapter under a per-owner advisory transaction lock and persists changed records with an expected-revision guard; reads load only requested, readable trackers before permission filtering. `observation-store.integration.test.ts` replays `0, 18, 15, 15, 0, 0` through PostgreSQL, stores one record for four concurrent confirmations, keeps erased rows payload-free, and denies cross-owner, sensitive-without-grant and archived-tracker access. Remaining: verified I1 grants, chart/API/MCP wiring, Undo, Trash/restore, export and cross-device acceptance.

**HTTP surface — Habits and goals owner.** `routes/observations.ts` adds tracker list/create/archive and direct-entry log, erase and history under `tracking:read`/`tracking:write`, human-only writes, and agent-invisible sensitive trackers ([API notes](../../mcp.md#tracker-and-observation-api)). `observations.integration.test.ts` covers log, correction, exact and stale retries, erasure without recreation, value/unit validation, restricted coverage with a null total for agents and strangers, and denied agent, read-only and cross-owner writes. Remaining: chart and timer wiring, agent grants, Undo, Trash/restore and export. MCP read tools `list_trackers` and `list_observation_history` mirror the API reads with restricted coverage preserved; agent writes wait for I1 grants.

**Chart link — Habits and goals owner.** A checkbox or number Ask step may carry `trackerId` (yes/no tracker for a checkbox, numeric for a number; validated on save). `ritual-service` logs a submitted answer through the observation store in the same transaction, keyed by owner, occurrence and step with the occurrence revision as source revision, so edits correct one observation, drafts never log, a confirmed No is recorded and an archived tracker stops new logs without blocking the ritual. `ritual-tracker-link.integration.test.ts` covers draft 0 → confirm 18 → correct 15, one record per linked step and link validation. Linking a private tracker is rejected until ritual reads enforce tracker privacy, and deleting a ritual deletes the observation rows logged from its occurrences. The Expo ritual step editor offers a "logs to" picker on checkbox and number Ask steps with only matching, active, non-private trackers, and changing a step's kind clears its link. Remaining: timer confirmation (needs C4 timer lifecycle).

**Undo, Trash and export — Habits and goals owner.** Trash and restore are revisioned adapter commands (`POST /v1/observations/trash`, `/restore`, human-only). A repeat from another device is a no-op, a stale restore conflicts, trashed entries leave history and totals, a correction to a trashed entry stays in Trash, and `view=trash` lists them with a `null` total. Undoing a correction re-logs the earlier value with `expectedRevision`. `GET /v1/observations/export` returns every readable tracker and unerased entry with full revision history and Trash state; agents never receive sensitive trackers. No migration: Trash state lives in the record JSON. Remaining: MCP Trash/export tools wait for I1 agent write grants.

- [ ] Bind confirmed chart steps to one observation per owner, occurrence and step across response revisions. Link direct entries and timers explicitly. Distinguish unanswered from No. Replay draft, confirm 18 minutes, correct to 15, retry offline, erase and rerun. Expect 0, 18, 15, 15, 0, 0.
- [ ] Log a reliable observation with actor, source and Undo once across devices. Keep a sensitive observation private by default. Verify it cannot influence another workspace, a shared Project or an agent export without a specific grant.
- [ ] **Tasks** introduce typed definitions and dated entries for yes/no, count, duration, rating, quantity with unit and short text. Record owner, observed time, zone, logging time, source and revision. Preserve units when editing a definition.
- [ ] Offer “log a walk” from a task, ritual or direct entry. Distinguish observed zero, skipped, unknown and corrected. Backdate explicitly. A missing entry never becomes a failed day.
- [ ] Route ambiguous capture through a small choice. Recommend a task for “buy shoes”, a check-in for “walked 20 minutes” and a habit for “walk three mornings a week”. Do not create multiple records by default.
- [ ] Add scoped API and MCP reads and writes with selected trackers, export, Trash, restore and erasure. Require opt-in for sensitive sharing. Test duplicate offline submission, correction after sync, unit changes and a denied tracker in search and totals.

## D3 · Habits that fit the day

**Adapter evidence — Tasks owner.** Weekly progress uses explicit occurrence links, the supplied week boundary and persisted zone, with prospective targets and one count per eligible window. Focused tests distinguish logged, skipped, paused and unknown windows, preserve progress through corrections/travel and deny unselected or sensitive trackers. Evidence hashes use exact ID ordering, including Unicode variants; usable intervals may end at the exclusive local-week midnight boundary. Remaining: habit editing/logging UI, durable week/occurrence storage, real C3/P1 integration, quiet-hours/device behavior and complete manual acceptance.

**Habits view · Tasks four views owner.** Migration 0248 adds `habits` (one per tracker, with every past
weekly target) and `habit_adjustments` (one answered suggestion per habit and week).
`habit-service.ts` feeds the weekly adapter: Monday weeks in a kept time zone, one count per day,
prospective targets, pause, archive and restore. The Expo Tasks workspace gains a Habits page with
one-tap logging, Undo, backdating within the week, amounts and one suggested free time a week;
Lists, Projects and Browse share one page. `habits.integration.test.ts` covers retries, day counts,
target changes, a zone change, concurrent answers, unknown calendar coverage and agent and
cross-owner denial; `habits.test.tsx` covers the screens. Remaining: cue prompts, protected time,
occurrence links, logging from charts in this view, quiet hours, device acceptance and agent writes.

- [ ] Build a habit from a definition, frequency, flexible window, cue and optional protected time. Reuse C3 prompts and P1 availability. “reserve 20 minutes tomorrow?” offers the least disruptive feasible slot. Skipping leaves tomorrow's plan intact.
- [ ] Distinguish planned sessions from observations. Link an entry to a specific occurrence without inferring completion from a calendar block. Include pause, travel, restart and changing targets prospectively.
- [ ] Offer logging from Habits, morning and evening charts and authorized agent evidence. Deduplicate the same observation across all three. Show weekly progress and at most one suggested fix per week for a slipping habit, even after retries. Test a manual week without an agent. Respect quiet hours and privacy on devices. Use a neutral summary such as “2 walks recorded”. Keep streaks out of Habits.
- [ ] Prove one log meets at most its eligible window, a skipped cue does not erase progress and changing zones does not manufacture a missed or duplicate day.

## D4 · Reviews with evidence

**Current increment · Habits and goals owner.** The weekly snapshot route now supports the explicit
human-only `POST /v1/today/weekly-review/tasks` path, projected source coverage and allowlisted
reopening of current and legacy snapshots. Default agent source requirements are preserved.
No new sources or migration are introduced. API behavior is recorded in
[Weekly review API sources](../../mcp.md#weekly-review-api-sources).

- [ ] Accept Tasks-only save/retry, narrowed replay, revoked-source projection and erased-goal suppression through remaining delivery gates. Independent AC-02/03/05 review accepts the staged baseline; AC-04 complete verification and rollout remain pending.
- Focused evidence: `pnpm exec vitest run apps/api/src/openapi.test.ts apps/api/src/routes/today-dashboard.integration.test.ts packages/api-client/src/workstation.test.ts --maxWorkers=1 --testTimeout=30000` — 27 passed in 3 files at `3783380754c9fc90500e9071533e731c3474e713`, 63.67s. Covers actual historical values before pause/completion, source removal, revoked access, Tasks-only routing and legacy storage. This is focused evidence, not full verification or deployment proof.
- Erasure recovery limit: this reader withholds hard-deleted Goals and removed Finance goal source summaries as unavailable but does not purge stored JSON. Older deployed binaries can still replay that JSON. Keep historical reads away from old binaries and restore the patched reader before resuming them; storage erasure remains separate work.
- [ ] Add internal versioned references only after the allowlisting reader baseline is deployed and rollback safety is established. This first rollout stores legacy fields only, with null omitted sections; coverage is read-time projection. A separate Tasks-only POST path fails with 404 on older binaries; the typed client never falls back to full save.
- [ ] Complete independent acceptance and policy-complete frozen-candidate verification before merge; release evidence remains pending.
- Dependencies: I1 scoped access, D2 observations and P1 Calendar coverage are required before extending the snapshot to those sources. If an older server returns 404 for the Tasks-only path, recovery requires upgrading to a server that supports that path and retrying the same explicit request; never fall back to full save. Existing checklist items below remain open for the full D4 outcome.

- [ ] Save a Tasks-only review with versioned references and coverage. On reopening rebuild permitted fields. Revoke Calendar and a sensitive tracker, then search for a distinctive answer with ritual history access. Filter before matching or counting. Reveal no answer, derived explanation, count or misleading zero.
- [ ] Default to a weekly review and offer monthly and quarterly perspectives on the same observations. Distinguish a missed entry from a missed target. Test that the annual boundary and a mid-period target change preserve prior results.
- [ ] Reconcile goals, habit targets and observation history with original entries using [I7–I8](05-personal-intelligence.md#i7--inspect-and-export-all-data). Export a corrected observation, a skipped cue and an unknown day. Detect a duplicate log and a retroactively applied target. A later target must leave the earlier review explainable.
- [ ] **Tasks** extend the [weekly snapshot](../../../apps/api/src/routes/weekly-review.ts) with permission-checked time allocation, commitments, open correspondence, Finance questions and goals. Save source coverage and time range. Recheck disclosure when reopening saved results.
- [ ] Offer daily reflection, a weekly comparison and a monthly trend. Lead with the largest meaningful deviation and one proposed change. Link evidence, uncertainty and relevant context through I2. Suppress unsupported correlations and clinical conclusions.
- [ ] “keep the same target?” defaults to preservation. Changing a goal, making a follow-up task or reserving time requires a separate preview of the affected record. Send accepted planning work to P4. A dismissed suggestion stays dismissed for the same evidence.
- [ ] Verify sparse history, contradictory sources, changed targets, revoked access, cross-month boundaries and a review saved twice. Check that withheld data is never described as zero.

## D5 · Measure a session

**Adapter evidence — Tasks owner.** The stopped-session confirmation bridge keeps preview/discard unlogged, preserves active minutes and explicit chart links, and guards every reconfirmation revision. Focused tests cover 18-to-15 correction, duplicate confirmation, stale/conflicting retries, denial and erasure. Remaining: native controls, weekly/Goal presentation and device zone-change acceptance.

**Timer sessions — Habits and goals owner.** Migration 0266 adds `tracker_sessions`: one row per owner and client-chosen session ID, bound to a duration tracker in minutes, with at most one running or paused session per tracker. `tracker-sessions.ts` records start, pause, resume and stop on the server clock with revision guards, so a session survives sleep, restart and a second device, and repeated transitions are no-ops. Stopping never logs; `confirm` runs the stopped-session bridge and the observation store in one transaction, and `discard` logs nothing. `/v1/tracker-sessions` exposes this to people only. `tracker-sessions.integration.test.ts` covers a walk across midnight with an excluded pause (18 minutes), a retried confirmation, a correction to 15, simultaneous stops, discard, an erased log that a reconfirmation cannot revive, another owner and a non-duration tracker.

**Timer screen · Tasks four views owner · December 22.** A habit logged in minutes has Start, Pause, Resume and Stop on its page. The clock counts on from the server's last answer, so a reopened page or a second device shows the same session. Stopping asks “Log 18 minutes?” with the number editable; Log records exactly the number shown, with Undo, and Discard asks first because it cannot be undone. The habit's row says when a timer is running or waiting for an answer. [Screen tests](../../../apps/mobile/src/features/tasks/habits.test.tsx) cover each step. Still open: a locked-screen preview, matching a ritual entry for the same activity, and the weekly session list. Two narrow cases from review also remain: archiving a habit hides an open timer until the habit is restored, and a second device that logs an already logged session is offered Undo for the first device’s entry.

[Tasks comparisons](standalone.md#tasks) · Reuse C4 timing and D2 observations from Habits.

- [ ] Offer Start next to direct entry for a duration habit. Show elapsed time, Pause and Stop without opening a task. Recover one session across sleep and restart. Use a generic locked preview by default and require opt-in for more detail.
- [ ] On stop, preview active minutes with “log 18 minutes?” Allow correction or discard. Commit one observation only on confirmation. Reconcile with an existing ritual entry before counting the same activity twice.
- [ ] Open a weekly total to see the contributing sessions by day and time, the target in effect and any pauses. Provide a readable list alongside the chart. Let a person correct one session and see the weekly and goal totals update together.
- [ ] Verify a session spanning midnight, a device zone change, simultaneous stops and erasure. Show missing days as unknown. Keep D3’s one suggestion per week even after correcting a log.

## D6 · Habit and goal upkeep

**Adapter evidence — Tasks owner.** The weekly adjustment adapter keeps one decision identity through correction, dismissal and device retries. Decisions store opaque digests of versioned references, and proposal/read/answer reload permitted progress and revalidate current authorized availability, deadlines and revision; an accepted retry produces no new scheduling action. Paused proposals are hidden, and an expired choice can be replaced with a new revision of the same still-open weekly decision while dismissals remain final. Focused observation/ritual verification passes 96 tests with one worker. Remaining: durable uniqueness, real P1 availability, M3/Today/P4 handoffs, goal/Finance projections, quiet-hours and end-to-end upkeep acceptance. No checklist item is closed by these fixture-backed adapters.

[Operating rules](../../product/workspace-stewardship.md#tasks-upkeep) · These checks run within Tasks. Morning and evening charts remain voluntary inputs.

- [ ] In the [shared briefing](../../design/pages/decision-inbox.md), keep optional habit coaching behind real deadlines. Reuse a live choice in a chart’s Decide step without duplicating the count. Skip the chart without answering its decisions. A proposed prefill never becomes a log until confirmed.
- [ ] Load only permitted goals, habit definitions, effective targets and observations for the relevant local week. Distinguish paused, skipped, unreported and logged sessions. Show an existing goal’s next action without inventing a commitment.
- [ ] Deduplicate direct entries, chart answers, D5 timers and permitted evidence. Never infer a successful workout from a reservation alone. Trace an automatic entry to its source and let the owner correct or remove it without reimport on the next run.
- [ ] Compare remaining opportunities with the target and P1 availability. Offer one viable adjustment per slipping habit per week at most. Respect dismissal, travel, quiet hours and partial weeks. A yes to a suggested session never logs it as completed.
- [ ] Route goal conflicts to the weekly review with one tradeoff. Reuse the Finances projection for money goals. Do not expose balances to Tasks without permission or change a plan from a goal suggestion.

## Acceptance journey

- [ ] With two walks recorded against a goal of three, propose one feasible slot. Decline, change devices and rerun during the same week. Expect no repeated nudge or failed day. Confirm a later direct log updates progress once.
- [ ] Pause a walk at 18 minutes, restart the app and record it once. Correct it to 15 minutes from the weekly chart and verify the shared Goal changes by exactly three minutes without manufacturing a task or a failed day.
- [ ] Link “walk three times a week” to a goal. Log two walks, correct one, skip a cue and leave another day unknown. Show the exact supporting entries and one optional next step. Remove Calendar access and reopen the review. No private time or inferred habit leaks.
- [ ] Export the history, trash and restore an entry, then erase it and verify derived totals and search update under the [shared gates](README.md#how-to-close-a-slice).
