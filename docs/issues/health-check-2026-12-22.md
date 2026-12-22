# Fix what the Dec 22 production health check found

Three problems from the daily read-only check of production. Requested by Cooper.

## Findings

- **Flood (confirmed from production counts, read-only).** One upkeep run on Dec 18 asked 1,316
  review questions in two batches of 658, at 8:12 and 8:16 PM ET. At 8:16 PM the push sweep created
  298 pushes within two seconds, one per question and all from that run; 276 were accepted for one
  device. 10 Finance texts went out in the same ten minutes; the timing matches, the link is not
  traced. Production was stopped at 8:25 PM ET. PR 694 added a ceiling per person; nothing yet
  limited how many questions a run asks. Why 298 of the 1,316 became pushes is not explained.
- **Dropped accounts.** Plaid stopped returning two investment accounts of a healthy connection.
  Each blocked the whole Finance workspace, and nothing asked whether they were closed.
- **Calendar.** About 3,277 `calendar.event_synced` changes a week. Writes with the same provider
  revision were already skipped. In a sample of 50, 48 had a new revision with nothing nohmi shows
  changed.

## Done

- [x] Cap upkeep questions waiting on a person at 25, by merchant and amount, on every path that
  asks one. Held items keep their review flag.
- [x] No push per review question; Finance questions and action reviews within an hour share one.
- [x] At most three upkeep questions texted before an answer. The PR 694 ceilings are unchanged.
- [x] Ask "closed or reconnect?" per dropped account in the app, status and
  `explain_finance_upkeep_blocker`. Other accounts, upkeep and the monthly review continue.
- [x] `closed` on disconnect, for the app and MCP. Reconnect lets the person choose accounts again.
- [x] Skip the change record, audit row and `updatedAt` when a synced event has no new content.

## Limits

- Spending and income figures stay withheld while a cash or debt account is dropped. If every
  connected source is dropped, Finance still blocks.
- Questions asked before this change still count, so upkeep asks nothing new until fewer than 25
  of them are open.

## Remaining

- [ ] After deployment: Finance is not blocked by the two accounts, and the next calendar sync
  records only real changes.

## Evidence

- `question-limit.test.ts`, `finance-service`, `native-push-service`, `notification-service`,
  `finance-status-service`, `finance-maintenance-control`, `account-disconnect`, `account-repair`,
  `connector-service` and `plaid` tests in `apps/api` and `packages/connectors`.
- `account-management`, `bank-link` and `screens` tests in `apps/mobile/src/features/finances`.
