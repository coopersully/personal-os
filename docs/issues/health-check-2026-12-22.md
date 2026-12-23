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
- **Mail "stopped updating on Dec 18".** Mail was syncing. PR 661 added a one-time import of the
  whole Gmail history, which first ran when production restarted on Dec 22. The largest mailbox
  imports 25 conversations every six minutes, and nohmi held its last-synced time at the shutdown
  until that import ends. New mail was only checked after each 100 older conversations, about every
  30 minutes.

## Done

- [x] Cap upkeep questions waiting on a person at 25, by merchant and amount, on every path that
  asks one. Held items keep their review flag.
- [x] No push per review question. The run that asked sends one, which opens Finance review, and one
  alert an hour covers every other Finance ask already waiting.
- [x] At most three upkeep questions texted before an answer. The PR 694 ceilings are unchanged.
- [x] Ask "closed or reconnect?" per dropped account in the app, status and
  `explain_finance_upkeep_blocker`. Other accounts, upkeep and the monthly review continue.
- [x] `closed` on disconnect, for the app and MCP. Reconnect lets the person choose accounts again.
- [x] Skip the change record, audit row and `updatedAt` when a synced event has no new content.
- [x] A Mail pass that read all new mail records a successful sync while older history imports, for
  Gmail, iCloud and IMAP. Gmail checks for new mail at least every second pass during the import,
  except after a burst of more than 25 changed conversations, which it reads first.

## Limits

- Spending, income and Safe to spend stay withheld while a cash or debt account is dropped, and net worth
  while any is. If no other account of any kind works, Finance still blocks.
- A closed account leaves every total, its past spending and income included, as any account outside
  planning does. Reconnecting it later does not put it back in planning. When an
  agent records the closure, the activity entry names the agent, not the person's words.
- If a run rebuilds because its transactions changed, its questions are asked anew, so up to three
  more may be texted, within the PR 694 ceilings.
- Questions asked before this change still count, so upkeep asks nothing new until fewer than 25
  of them are open. Production had 654 open when checked. They stay in Finance review; clearing them
  is a separate choice for Cooper, because it changes production data.

## Remaining

- [x] The rollback source pins in `connector-reliability.md` already failed on main. The four changed
  files were reviewed, the pins refreshed and the checkpoint fixtures passed. The isolated replay it
  requires before an attended recovery has not been run.
- [x] After deployment: Finance is not blocked by the two accounts. Calendar synced at 20:50 UTC with
  no needless change recorded.
- [ ] After deployment: Today no longer says Mail stopped, while the history import continues.
- [ ] Reconnect one dropped account with a live bank and confirm the same account returns. OAuth
  banks are not expected to finish on iPhone until the redirect setup is done.

## Evidence

- `question-limit.test.ts`, `finance-service`, `native-push-service`, `notification-service`,
  `finance-status-service`, `finance-maintenance-control`, `account-disconnect`, `account-repair`,
  `connector-service` and `plaid` tests in `apps/api` and `packages/connectors`.
- `account-management`, `bank-link` and `screens` tests in `apps/mobile/src/features/finances`.
