# 2. Personal development

[Master plan](README.md) · [Task and tracking ontology](../../implementation/specs/2026-08-12-tasks-tracking-ontology-classification-design.md) · [Ledger design](../../implementation/specs/2026-08-12-tasks-and-tracking-ledger-design.md) · [Incoming decision](sources/product.md)

**Job.** Understand why today's work matters, record a check-in with one tap and see progress without maintaining another dashboard. Keep Tasks as the home. A task is finite, an observation records what happened, a habit describes a desired pattern and a goal evaluates progress.

**Assume integrated.** The goals draft establishes direction only. Preserve the existing simple goals, motives, Finance goals, chart answers and weekly snapshots as migration inputs. Never turn a remembered preference into a scheduled commitment.

## D1 · One goal and its next action

- [ ] **Tasks** add Habits and Goals alongside Today and Lists and Projects. Keep the day first. Extend a goal with horizon, status, priority, measure, baseline, target, unit and optional review cadence. Link parent goals, projects, tasks, trackers and motives by typed reference. Prevent cycles and preserve source permissions.
- [ ] Start with “what would you like to change?” Offer a measurable target when known. Let the person save an unmeasured direction. Show one optional goal line under a related task and open its progress and supporting records on demand.
- [ ] Support several legitimate contributions without double-counting one completed action. Keep an immediate reason on the task. Use one Goal ID across Tasks and Finances. Finances owns the authorized money projection. Restrict balances to users and hosts with Finance access. Editing the goal never changes a budget.
- [ ] Dry-run migration of existing goals and motives. Preserve IDs, dates, history and links. Surface uncertain matches for review. Compare totals, reopen archived examples and restore the old view before retiring any read path.

## D2 · Observations and check-ins

- [ ] **Tasks** introduce typed definitions and dated entries for yes/no, count, duration, rating, quantity with unit and short text. Record owner, observed time, zone, logging time, source and revision. Preserve units when editing a definition.
- [ ] Offer “log a walk” from a task, ritual or direct entry. Distinguish observed zero, skipped, unknown and corrected. Backdate explicitly. A missing entry never becomes a failed day.
- [ ] Route ambiguous capture through a small choice. Recommend a task for “buy shoes”, a check-in for “walked 20 minutes” and a habit for “walk three mornings a week”. Do not create multiple records by default.
- [ ] Add scoped API and MCP reads and writes with selected trackers, export, Trash, restore and erasure. Require opt-in for sensitive sharing. Test duplicate offline submission, correction after sync, unit changes and a denied tracker in search and totals.

## D3 · Habits that fit the day

- [ ] Build a habit from a definition, frequency, flexible window, cue and optional protected time. Reuse C3 prompts and P1 availability. “reserve 20 minutes tomorrow?” offers the least disruptive feasible slot. Skipping leaves tomorrow's plan intact.
- [ ] Distinguish planned sessions from observations. Link an entry to a specific occurrence without inferring completion from a calendar block. Include pause, travel, restart and changing targets prospectively.
- [ ] Offer logging from Habits, morning and evening charts and authorized agent evidence. Deduplicate the same observation across all three. Show weekly progress and at most one suggested fix per week for a slipping habit, even after retries. Test a manual week without an agent. Respect quiet hours and privacy on devices. Use a neutral summary such as “2 walks recorded”. Keep streaks out of Habits.
- [ ] Prove one log meets at most its eligible window, a skipped cue does not erase progress and changing zones does not manufacture a missed or duplicate day.

## D4 · Reviews with evidence

- [ ] **Tasks** extend the [weekly snapshot](../../../apps/api/src/routes/weekly-review.ts) with permission-checked time allocation, commitments, open correspondence, Finance questions and goals. Save source coverage and time range. Recheck disclosure when reopening saved results.
- [ ] Offer daily reflection, a weekly comparison and a monthly trend. Lead with the largest meaningful deviation and one proposed change. Link evidence, uncertainty and relevant context through I2. Suppress unsupported correlations and clinical conclusions.
- [ ] “keep the same target?” defaults to preservation. Changing a goal, making a follow-up task or reserving time requires a separate preview of the affected record. Send accepted planning work to P4. A dismissed suggestion stays dismissed for the same evidence.
- [ ] Verify sparse history, contradictory sources, changed targets, revoked access, cross-month boundaries and a review saved twice. Check that withheld data is never described as zero.

## Acceptance journey

- [ ] Link “walk three times a week” to a goal. Log two walks, correct one, skip a cue and leave another day unknown. Show the exact supporting entries and one optional next step. Remove Calendar access and reopen the review. No private time or inferred habit leaks.
- [ ] Export the history, trash and restore an entry, then erase it and verify derived totals and search update under the [shared gates](README.md#how-to-close-a-slice).
