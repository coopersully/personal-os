# Payday questions

Spec: [finance workspace plan](../product/finance-workspace-plan.md#payday), "Payday". Master plan
[F12](master-plan/06-product-completion.md) and [P5](master-plan/03-intelligent-planning.md).
Decided by Cooper on December 13: payday is a Finances job, not a ritual.

## Tasks

- [x] Amounts per goal from the approved budget or the goal's deadline, limited by what is left.
- [x] `finance_payday_choices` table, migration `0251_payday_holds`.
- [x] Service and routes under `/v1/finances/payday`: read, answer, moved, undo.
- [x] Holds lower Safe to spend everywhere it is shown (forecast, glance, setup).
- [x] MCP `get_finance_payday`, `answer_finance_payday`, `mark_finance_payday_moved`,
  `undo_finance_payday_answer`.
- [x] Finance host instructions v6: explain a question, never answer it alone.
- [x] Payday screen in the Expo app, linked from Finances Overview.
- [x] Questions in the shared decision stack: Finances decisions and the evening chart.
- [x] One "arrived" row in Today for three days, with no agent needed.
- [x] Try both screens in a browser against the Expo web build.
- [ ] See a real paycheck in production.
- [ ] Try the screen on a device.

## Choices made while building

- A yes is a hold, not a transfer. nohmi cannot move money, so the screen says so and offers "I
  moved it".
- A hold ends on the next payday. A forgotten hold therefore can't hide money for good, and the
  next paycheck asks again.
- With several confirmed schedules, the latest paycheck asks. Holds from the earlier one stay.
- Today shows one row per paycheck with open questions and no amount, because widgets show row titles. It leaves after
  three days; Finances keeps asking until the next paycheck. It adds no notification.
- A payday question has no "Remind me tomorrow". It closes by itself.
- Goals only. Savings lines without a goal are not asked about yet.

## Found while trying it in a browser

- Plan your week, Tasks agent and Calendar agent opened Today instead, because the Expo route list did
  not name them. Fixed, with a test that reads the screen folders.
- The Finances overview never left its loading placeholders when opened directly: the Finance setup
  check waits for the signed-in account in a cache that never held it. Fixed. This was on main before
  payday.

## Evidence

- `apps/api/src/finance/payday-service.integration.test.ts` (PostgreSQL): predicted, pending,
  ambiguous and reversed deposits, a real sync refresh, amounts, shortfalls, holds in Safe to spend,
  expiry, Undo, two answers at once and another person's choice.
- `packages/domain/src/finance/payday.test.ts`, `apps/api/src/routes/finance-payday.test.ts`,
  `packages/api-client/src/features/finance-payday.test.ts`,
  `packages/api-client/src/features/payday-decision.test.ts`,
  `apps/mcp/src/tools/finance-attention.test.ts`,
  `apps/mobile/src/features/finances/payday.test.tsx`,
  `apps/mobile/src/features/decisions/inbox-stack.test.tsx`,
  `apps/api/src/today-glance-service.test.ts`, `e2e/expo-workstation.spec.ts`.
