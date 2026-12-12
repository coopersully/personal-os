# 02: One glance payload for Today, widgets, the morning notification, the menu bar and Siri

- **Status:** in review (#505)
- **Pull request:** #505, base #502
- **Decisions:** 9, 10, 17 (and the data behind 3, 4, 5, 13, 18)

## Scope

A versioned `TodayGlance` domain type (`packages/domain/src/today-glance.ts`). `GET /v1/today/glance`
(scope `today:read`), the API client method `getTodayGlance()`, and a read-only MCP tool,
`get_today_glance`. The payload carries:

- the verdict;
- up to 5 needs-you items in fixed order: overdue, timed today, due today;
- up to 3 open checklist items. The expanded screen requests `?includeDone=true` to add
  `doneToday` for the planning day. Both Tasks and Reminders grants are required. Other callers
  keep the compact version 1 shape. An optional `late` flag marks a missed deadline on a row
  outside Needs you;
- the next event with a leave-by time;
- the money line;
- the handled count;
- each source's checked-at time and coverage: covered, stale, failed, not connected or no access.

## Acceptance

- An unconnected or failed source is never counted as clear. A stale or failed connected source
  replaces the verdict with "Last checked 6:10" ("Last checked yesterday 6:10" when the check was on
  an earlier day in the person's zone), or "Couldn't check Mail" when that source has no successful
  check; a covered source's time never stands in for it.
- A source that cannot be read is marked failed and the rest of the glance still answers. A failed
  agent-directory or decision-queue read fails the decision's workspace, so it never reads as clear.
- Without an agent there are no reasons and no decision rows.
- A caller without a workspace's read scope gets `no_access` for that workspace, and a `no_access`
  source contributes no rows or count. Tasks needs both `tasks:read` and `reminders:read`; with one,
  it is `no_access` and shows nothing. When the grant hides every connected workspace,
  the verdict is `no_access` ("nohmi can't see your workspaces from here"), not "Set up a workspace".
- A source is stale when its owning workspace says so, or after 2 h Mail / 6 h Calendar / 24 h
  Finances without a successful check. A provider that is retrying counts as covered while its last
  result is still fresh; only health needing reconnection or operator attention is failed.
- Finance coverage ignores accounts excluded from planning, accounts disconnected on purpose and
  bank accounts still being linked (never synced, not connected), as the Finances glance does.
- The money line is the Finances glance's own left-to-spend sentence; Today computes no money. It is
  read separately: if the Finances glance fails, the line is null and logged, and coverage still
  comes from the accounts.
- A record in "needs you" is not repeated in the checklist.
- Mail rows, Mail's need-a-reply total and the handled count come from Mail's own `glance()`, the
  service behind `GET /v1/mail/glance`, so Today and Mail's widgets share one rule owner. Mail
  coverage uses each account's health and last sync from Mail's setup context: Mail's glance
  reports only the newest sync across accounts (`checkedAt`), which would let one stopped account
  read as covered, so Today keeps the oldest account's sync.

## Verification

- Unit tests: domain glance, glance service and glance wiring, plus the OpenAPI, API client and MCP
  catalog, surface and server tests.
- PostgreSQL integration tests (`apps/api/src/today-glance.integration.test.ts`): the route's
  `today:read` requirement, per-workspace `no_access` over a real agent token, cross-owner
  isolation, and Mail's glance as Today reads it (open card title, snoozed card, another person's
  card on the same subject, the need-a-reply total).
- `tsc` passes for domain, api, api-client and mcp. Biome passes on changed files.

## Review findings fixed (independent review of #505)

- B1 Finance coverage ignores intentionally disconnected and excluded accounts.
- B2 Freshness agrees with the owner: Finance's own `stale` state and 24 h limit; Calendar has no
  stale state of its own, so its health decides failure and 6 h is the upper bound.
- S1 Failed decision or agent-directory reads block clear; decision reads run together.
- S2 Tasks is covered only with both task and reminder grants.
- S3 Calendar uses the source's health alone.
- S4 Retrying counts as covered while fresh (this document and the implementation log).
- S5 The money line comes from the Finances glance (#510).
- S6 Integration tests above.
- S7 `no_access` verdict for scope-limited callers.
- One-time version exception: the `no_access` verdict kind (S7) and the required
  `verdict.uncheckedWorkspace` field (O2) were added within version 1, because no client decodes
  version 1 yet. From now on any new verdict kind or required field bumps the version.
- S8 Workspace adapters live in `apps/api/src/today-glance-wiring.ts`; `app.ts` only registers.
- O1 A failed source logs `sourceOutcome: "failed"` with the response's own 200 status.
- O2, O3 Stale line wording above.
- From #515's review: the checklist leaves out records already in "needs you".

## Re-review findings fixed (246c6d69)

- N1 A partly readable workspace (Tasks with one grant) contributes no rows, count or checklist.
- N2 A bank account still being linked no longer fails Finances.
- N3 The money line is read separately from Finance coverage.
- N4 The version exception is recorded above and in the domain doc comment.
- N5 The implementation log no longer calls #510 unmerged.

## Follow-ups

- `leaveBy` is always null: events have no travel-time field.
- Decision rows cover schedule proposals only. Mail, Finance and rule decisions need a server-side
  decision queue.
- Finance reviews add no rows yet.
- [Daily checklist](../pr-470-daily-checklist.md) uses one Tasks workspace snapshot. Count
  outstanding reservations once, including carryover, even when they have no deadline. If more
  than 2,000 records match, report failed Tasks coverage instead of returning partial results.
- `handledCount` counts Mail only: rule-filed mail and agent archives, snoozes and drafts.
- Done at the main catch-up: Today reads Mail through Mail's `glance()`. The Today-side
  `needsReplyThreads` and `needReplyRule` are gone; Mail's `ruleViews` is the one rule owner, and
  the Mail integration case now exercises `mail.glance()`.
- Mail's glance has no stale state of its own, so Mail staleness is still Today's 2 h limit on the
  oldest account sync. If Mail adds an owner stale state or a per-account checked-at to its glance,
  Today should read that instead.
- Reading the Finances glance records a Finance verdict change (`finance_glance_verdicts`), so
  the Today glance GET is not side-effect free either.
