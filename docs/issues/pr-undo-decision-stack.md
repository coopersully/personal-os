# Undo for the shared decision stack

The swipe `DecisionStack` (PR #613) supports Undo through `confirmWithUndo`, but only when the
caller supplies a real server inverse. No decision kind had one, so no Undo ever showed. This
effort adds those inverses and wires them in.

## Decision kinds and their inverse

| Stack | Decision | Inverse |
| --- | --- | --- |
| Today | Tasks schedule proposal (accept/decline) | `POST /v1/decisions/schedule/tasks/:id/undo` |
| Today | Calendar schedule proposal (accept/decline) | `POST /v1/decisions/schedule/calendar/:id/undo` |
| `/finances/decisions` | Finance category decision (accept/decline) | `POST /v1/finances/inbox/:id/undo` |

- Window: `DECISION_UNDO_WINDOW_MS` (2 minutes, server clock). The app's Undo toast lasts 10 s.
- Schedule: a decline reopens the proposal while its source is unchanged; an accept moves the task
  or local event back to `previousAt` (only while it is still at the proposed time) and reopens
  the proposal against the restored source revision. Human-only, like answering.
- Finance: the answer records its own inverse in `resolutionProvenance.undo` (previous status,
  note and provenance; for a category answer the transaction's earlier category fields, single
  allocation and the classification decisions it created). Undo restores them, retracts the
  classification, writes a transaction revision and an audit event, and reopens the case. Only
  the actor who answered, only while the category and breakdown are unchanged.
- No inverse is recorded, so no Undo is offered, for maintenance-issued questions (their
  maintenance lineage is superseded and the action request withdrawn; neither can be reopened)
  and for link or profile answers.
- Existing undo paths (review-batch undo, stated-decision undo, Mail recap undo) cover other
  flows and do not apply to a single Inbox answer or a schedule proposal.

## Tasks

- [x] Schedule proposal undo route with window, source-change and scope guards.
- [x] Finance Inbox answer records its inverse; `undoFinanceReviewAnswer` service + route.
- [x] api-client: `undoScheduleProposal`, `undoFinanceReviewAnswer`, `answerFinanceDecision`,
  `undoFinanceDecision`, `undoScheduleDecision` (lost-response recovery reads the record back).
- [x] Today and Finance stacks pass `undo` to `DecisionStack`; one Sonner toast with Undo.
- [x] MCP `undo_finance_review_answer` (catalog, operation definition, capability, dictionary).
- [x] Tests: stack refused-undo, Finance stack Undo, Today undo outcomes, API integration.
- [x] `docs/mcp.md` describes the new tool.

## Verification evidence (Dec 18 2026)

- `pnpm exec vitest run apps/api/src/finance/inbox-answer-undo.integration.test.ts
  apps/api/src/routes/schedule-proposals.integration.test.ts
  apps/api/src/today/workspace-decisions.integration.test.ts
  apps/api/src/finance/inbox-service.integration.test.ts
  apps/api/src/today/glance.integration.test.ts`: 5 files, 26 tests passed.
- `pnpm exec vitest run apps/mobile/src/features/decisions apps/mobile/src/features/briefing
  apps/mobile/src/app-tests/decision-routes.test.tsx packages/api-client apps/mcp packages/domain
  apps/api/src/openapi.test.ts`: 161 files, 1872 tests passed.
- `apps/api/src/finance/legacy-maintenance-evidence.integration.test.ts`,
  `ledger-repair.integration.test.ts`, `finance-service.integration.test.ts`: passed (one
  finance-service cashflow-audit test failed once and passed on two reruns; unrelated timing).
- `integration/workspace-agent/operation-cases.test.ts`: passed.
- `tsc --noEmit` for apps/api, apps/mcp, apps/mobile, packages/api-client, packages/domain: clean.
- `biome check` on touched files, feedback, import-boundary and icon contracts: clean.
- No migration: the inverse lives in existing jsonb (`resolution_provenance`, proposal json).

## Follow-ups

- No MCP tool for schedule-proposal undo: answering a schedule proposal is human-only
  (`requireHuman`), so MCP can neither answer nor undo one; parity holds.
- Mail rule decisions are not in either stack today; if they join, `mail` rule decline/activate
  needs its own inverse.
- Full `pnpm verify` on the frozen candidate is left to the orchestrator.
