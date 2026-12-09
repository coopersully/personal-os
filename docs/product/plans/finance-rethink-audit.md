# Finance rethink audit

- Date: 2026-12-08. Read-only audit: no code, Linear issue or production record was changed.
- Code read: branch `claude/project-thread-ck9oak` at `5aaa4c1b` (`origin/main` `bfff1b55` plus 27
  commits). Paths are relative to the repository root.
- Production read: the real account through the nohmi MCP connector, read tools only
  (`get_nohmi_context`, `get_finance_guided_setup`, `get_finance_inbox`, `list_finance_questions`,
  `get_finance_status`, `get_finance_onboarding`, `get_finance_budget_start`,
  `get_finance_maintenance_history`, `list_automation_host_schedules`,
  `get_finance_automation_settings`, `search_user_knowledge`). Production runs the Dec 5 release.
- Linear read: Linlet, Nohmi project in both the `coopersully` workspace (`COO-*`) and the `nohmi`
  workspace (`NOH-*`). The second was read because the code and docs now cite `NOH-*` IDs.
- No balances, account numbers or personal figures appear here; behaviour only.
- Labels: **Verified** means read in code or returned by production. **Inferred** means my
  explanation connecting the two. Line numbers marked "delegated" were read by a sub-audit and
  spot-checked, not all re-read.
- Lens: Felix Rieseberg's four kinds of ambition (altitude, depth, range, mindset).

## 1. Summary: the five most important changes, ranked

1. **Make the maintenance loop finish, and measure it by outcome.** In production the Finance
   routine is invoked twice a day and reports healthy, yet the only canonical maintenance run has
   been `blocked` since August 23 and nothing has been applied since. One retired duplicate copy of
   a card and two legacy account rows are enough to block every run, because any blocked source
   blocks the whole run (`apps/api/src/finance-status-service.ts:753-756`,
   `apps/api/src/finance-maintenance-service.ts:751-757`). The backlog has only grown. Fix the
   blockers' scope, retire duplicates automatically (NOH-227), and report "nothing closed in N
   days" as a failure.
2. **Let the agent close what it can prove, and ask only what changes the answer.** Over a thousand
   internal movements wait for a person because confirming a transfer is person-only
   (`apps/api/src/finance-service.ts:8412-8420`) and automatic pairing needs a unique exact match
   (`:2172-2175`). Questions have no materiality threshold, no grouping and no expiry, so the
   person is asked what a purchase of a few dollars "represented"
   (`apps/api/src/finance/review-prompt.ts:14`). Replace this with proof-carrying auto-resolution,
   a default for small items, and a weekly question budget.
3. **Verify with an outside judge: the bank's own balance.** Nothing compares the ledger with
   provider balances, no forecast is ever scored against what happened, and "ledger health" is
   seven counts (`apps/api/src/finance-service.ts:9901-9946`). The "Am I okay?" verdict is gated on
   sync freshness only. Add per-account balance reconciliation, forecast backtesting and a
   categorisation holdout, and gate the verdict on them.
4. **Stop shipping a client the server cannot answer.** Eight endpoints the iPhone calls do not
   exist on the Dec 5 server; there is no version or capability handshake; the substitute is four
   hand-written 404 catches and a string match on an error message. Setup auto-opens into a dead
   end (NOH-266). Add one capabilities read, a contract test against the deployed release, and
   deploy `main` when it merges.
5. **Collapse to one of each.** There are seven setup surfaces, three profiles, four "waiting on
   you" surfaces, seven budget editors, two web review UIs, two Linear workspaces with duplicated
   open issues, and three documents that disagree on whether an agent may approve a budget. Pick
   one owner for each and delete the rest.

## 2. What Finance should own: the outcome, in verbs

Finance does not own a ledger, a budget table or a review queue. Those are means.

**Outcome.** Cooper can spend, save and give without checking, because nohmi will tell him, before
it matters, when something needs him, and is right when it says he is okay.

In verbs:

- **Answer** "can I spend this before payday without touching a reserve?" in one line, and be
  right. Being right is measured (section 5), not asserted.
- **Keep** the books true to the bank: every account's ledger adds up to its reported balance, or
  nohmi says which account does not and why.
- **Recognise** his own money moving between his own accounts, so that income and spending mean
  what he thinks they mean.
- **Notice** what changed: a bill that rose, pay that did not arrive, a charge that looks wrong, a
  duplicate.
- **Decide** routine bookkeeping itself, show its reasoning, and make every decision undoable.
- **Ask** only when the answer changes a number he would act on, at most a few times a week, with
  a proposed answer he can accept in one tap.
- **Prepare** the plan and each month's close, and bring him a decision, not a form.
- **Remember** what he said once, so that he is never asked twice.
- **Never move money**, pay, trade or change a budget without his confirmation of the exact change.

The current system optimises a different thing: never recording a guess. The result is a ledger
that is safe and unusable: the saved agent guidance for the real account itself says the derived
income and safe-to-spend figures must not be quoted until the transfer backlog is reconciled
(production `get_finance_guided_setup`, guidance version 5, last updated August 17). The goal
behind the goal is a trusted number, and a number nobody may quote has failed regardless of how
careful the bookkeeping was.

Hard targets (mindset), each checkable from stored data:

| Target | Today (production, behaviour only) |
| --- | --- |
| Open questions waiting on the person: 3 or fewer, none older than 14 days | 13 inbox items and 4 action questions, all about three months old; oldest outstanding work dates from late July |
| Internal movements auto-recognised with proof: 95% or more | Over a thousand candidates, none resolved by automation |
| Every planning account reconciles to its bank balance within one cent, or is named | Not measured anywhere |
| Median days from transaction to settled category: 2 or fewer | Not measured; months for the backlog |
| Verdict backtest: "okay" was followed by no shortfall before payday in 95% of periods | Not measured |
| A maintenance run settles every scheduled day, or a named repair reaches the person | Last run blocked since August 23 while the schedule reads "expected" |
| Setup: one bank sign-in and five taps (NOH-195) | Setup revision 0, never completed, after four months of use |

## 3. Findings

### 3.1 Breakage and reliability

**B1. Maintenance has not run to completion since August; the schedule says it is healthy.**
- Evidence (verified, production): `get_finance_maintenance_history` returns three items: a
  historical legacy run, a run that failed terminally on August 17 with `finance_rulebook_changed`,
  and the current run, `blocked` at `preflight` since August 23. `get_finance_status` returns
  `state: blocked` with `oldestOutstandingAt` in late July. `list_automation_host_schedules` shows
  the Claude routine active, version 95, observed today, health `expected`.
- Evidence (verified, code): schedule health is derived from declared cadence and observed
  invocation, not from results (`expectationBasis: declared_cadence` in the production payload).
  Any blocked source produces a blocker (`apps/api/src/finance-status-service.ts:753-756`,
  `:779-783`) and any blocker settles the run as blocked
  (`apps/api/src/finance-maintenance-service.ts:751-757`, `:920-926`).
- Evidence (verified, production): the blockers are a reconnect on a stale duplicate card row, two
  `finance_provider_item_migration_required` rows whose recovery is `operator`, and
  `legacy_maintenance_unverified`. The live copy of that card is connected and current.
- Inferred: the twice-daily routine starts, receives the blocked run, and stops. I did not read the
  host's transcripts.
- Impact: the central promise, an agent that keeps the books, has delivered nothing for fifteen
  weeks, silently. This is the main reason "we keep running into issues": the loop that would catch
  problems is itself stuck.
- Fix: (a) compute blockers only from accounts that are in planning and not superseded by a
  connected duplicate; a dead copy degrades coverage, it does not stop work on healthy accounts
  (the MVP spec already says "A failed account does not hide useful work on other accounts",
  `docs/product/finance-workspace-plan.md:176`). (b) Give `operator` recoveries an owner: run the
  provider-item migration for the two legacy rows as a one-off, then delete the code path.
  (c) Schedule health becomes outcome-based: `stalled` when no run has settled `completed` or
  `completed_with_questions` in 48 hours, surfaced on Today.

**B2. One real account can exist as several rows, and nothing merges them.**
- Evidence: production lists three stale copies of one card beside the live one; NOH-227 documents
  it and its cause. The link-time guard skips rows with no provider item record and rows marked
  `finance_account_disconnected` (`apps/api/src/finance-provider-item-service.ts:249-263`).
  Resolution is manual, "without merging transactions"
  (`apps/mcp/src/tools/finances-management.ts:186-202`, delegated).
- Impact: debt and net worth count the card more than once; every card payment has several equal
  legs, so the "exactly one counterpart" pairing rule (`finance-service.ts:2172-2175`) can never
  match; and the dead copies block maintenance (B1). One defect feeds three others.
- Fix: NOH-227 as written (reuse the row on relink, match stale rows, auto-merge the certain cases,
  run once over existing data). Ship it before anything else in the plan.

**B3. The iPhone calls eight endpoints the deployed server does not have.**
- Evidence (verified by diffing `d43147ef`, the last `origin/main` commit on Dec 5, against HEAD):
  `GET /v1/finances/glance`, `GET /v1/finances/setup/draft`, `POST .../setup/draft/confirm`,
  `POST .../setup/draft/bills`, `GET .../setup/mail-accounts`, `POST .../mail-accounts/scan`,
  `POST .../mail-accounts/:id/answer`, `GET /v1/finances/budget/rollover`
  (`packages/api-client/src/features/finances.ts:273-308`, `:781`). All are merged to `main`
  (#461, #488, #510) and not deployed. NOH-266 is the resulting bug report.
- Impact: the "Am I okay?" card disappears, carry-over shows nothing, and setup cannot run.
- Fix: see B4 and B5. The gap is deploy lag, so the cheapest fix is to deploy.

**B4. There is no contract handshake; degradation is four ad-hoc guesses.**
- Evidence: the API exposes only `/health/live` and `/health/ready`
  (`apps/api/src/app.ts:1067-1068`); the client sends no version header
  (`packages/api-client/src/client.ts:203-229`, delegated). The substitutes:
  `apps/mobile/src/features/finances/overview.tsx:143-158` (404 becomes `null`),
  `apps/mobile/src/features/finances/budget-carry.ts:25-29`,
  `apps/mobile/src/features/finances/setup-flow.tsx:233-235`, and
  `apps/mobile/src/features/decisions/finance-decisions.tsx:107-111`, which detects an old server
  by comparing `error.message` to the literal `"The requested endpoint does not exist."`.
- Defects inside the substitute:
  - `apps/mobile/src/components/read-failure.ts:17-21` reports every `404 not_found` as "The server
    doesn't have this yet". The API uses the same code for a missing record, so a deleted
    transaction is explained as an outdated server.
  - Schema-parse failures have no path of their own and fall to "Something went wrong" with the
    raw error message as detail (`read-failure.ts:39-42`). Inferred: that is Zod issue text in a
    toast.
  - `overview.tsx:180`, `setup-flow.tsx:135` and `setup-mail-accounts.tsx:133-238` call the new
    endpoints with no guard (delegated).
  - `apps/mobile/src/features/finances/setup.tsx:38-42` auto-opens setup once per session; on the
    deployed server that lands on "Setup needs a newer nohmi server" with a "Try again" button
    that cannot succeed.
  - A widened enum (`carryover: "none" | "by_settings"`,
    `packages/domain/src/finance/maintenance.ts`) will fail to parse on an older installed client
    once the server deploys (inferred; the drift runs in both directions).
- Impact: each new endpoint adds another hand-written guess, and each guess hides a real failure.
- Fix: one `GET /v1/capabilities` returning the release SHA and a list of feature keys
  (`finance.glance`, `finance.setup_draft`, `finance.rollover`, ...). The client reads it once per
  session and renders by capability, never by catching 404. Delete the four catches and the string
  match. Give missing routes a distinct error code (`route_not_found`) so a missing record is never
  called an old server. Additive-only response rule, enforced by a schema-compatibility test
  between the client's schemas and the deployed release's.

**B5. `main` is days ahead of production, and the mobile build is ahead of `main`.**
- Evidence: 34 commits landed on `origin/main` between Dec 5 and Dec 8 with production still on
  Dec 5; the implementation log calls merged work "not merged"
  (`docs/product/implementation-log.md:3`, `:22`, `:37`). COO-15 "Production deployment is failing"
  (Urgent) and COO-20 "Production health check is failing" (High) have sat in Todo since
  September 9 with no update.
- Inferred: releases are batched by hand, so client and server drift is the normal state.
- Fix: deploy on merge to `main` behind the existing controller; block a TestFlight build whose
  required capability keys are not live; close or re-verify COO-15 and COO-20.

**B6. Personal rules are hard-coded in shared service code.**
- Evidence: a landlord-name regex decides what rent is (`apps/api/src/finance-service.ts:538-540`),
  a bank-specific vault regex decides what a transfer is (`:542-544`), and two merchant names are
  exempted from duplicate counting (`:9919`).
- Impact: these silently encode one person's bank and landlord for every tenant, contradict "One
  person's habits never become platform defaults"
  (`docs/product/finance-workspace-plan.md:92`), and will mislabel other testers' data (NOH-195
  names two more people).
- Fix: move each into per-user rules and knowledge; delete the regexes.

**B7. A 10,779-line service is the unit of change.**
- Evidence: `apps/api/src/finance-service.ts` is 10,779 lines beside 70 other `finance*.ts` files
  and 214 files in `apps/api/src/finance/`; the web's `features/finances/page.tsx` is 3,526 lines;
  the MCP catalog exposes roughly 230 Finance tools. 33 Finance-titled commits landed on `main`
  since November 1.
- Inferred: the same concept is implemented more than once (three safe-to-spend variants, L4), and
  each fix lands in one copy. This is the structural cause behind recurring regressions.
- Fix: no rewrite. Each step in section 6 moves one calculation into `packages/domain` with one
  caller path and deletes the duplicates it replaces.

### 3.2 Logic

**L1. Transfers: narrow pairing, then person-only forever.**
- Evidence: candidates come from provider transfer categories and two regexes
  (`finance-service.ts:546-554`, `:2091-2100`). Auto-pairing needs opposite direction, equal amount,
  three days, and exactly one counterpart on both sides (`:2168-2175`). Everything else is queued
  with "no internal counterpart is confirmed" (`:2272-2281`). Agents may not confirm (`:8412-8420`)
  and maintenance skips candidates (`finance-maintenance-service.ts:312`). There is no learning and
  no expiry.
- Worse: an unresolved candidate is counted by its provider direction, so its outflow is spending
  and its inflow is income (`apps/api/src/finance/recognition.ts:101-103`, `:588-606`, delegated).
- Impact: for someone who moves pay through several envelopes every payday, income, spending and
  budget pace are inflated by design until a person clears a queue of over a thousand items.
- Fix: section 4.6.

**L2. Questions are generated per transaction, with no sense of whether the answer matters.**
- Evidence: every provider confidence below HIGH flags a transaction
  (`finance-service.ts:564-566`); the auto-apply threshold starts at 0.985 (`:341`); every flagged
  settled row gets a case. `impactAmount` is stored and never used as a gate. Prompts are fixed
  templates (`apps/api/src/finance/review-prompt.ts:11-25`). Production shows ten consecutive
  "What did this transaction at ... represent?" items for small everyday purchases, each with the
  note that evidence "does not establish a specific purchase".
- Fix: section 4.5.

**L3. An answer does not close a question.**
- Evidence: a free-text reply writes `resolution: { type: "clarify", ... }` and leaves `status`
  open (`apps/api/src/finance/review-action-service.ts:352-371`). Production shows two items where
  the person's clarification is recorded and the item is still open three months later. The spec
  intends the split ("Answering a question records evidence; resolving an item records an applied
  outcome", `docs/product/finance-workspace-plan.md:262-264`).
- Impact: from the person's side they answered and nothing happened.
- Fix: the answer triggers resolution in the same turn. If the agent can now decide, it decides
  and shows the result; if not, it says exactly what is still missing. A clarified item never sits
  in "open".

**L4. Three different "can I spend" numbers.**
- Evidence: safe to spend is `max(0, lowest forecast balance)` and is not gated on ledger state
  (`finance-service.ts:5628-5638`). Position spendable returns `null` unless every dependency is
  verified (`apps/api/src/finance/position.ts:186-209`, delegated). The guided-setup variant counts
  `needs_review` bills as well as active ones
  (`packages/domain/src/finance/setup-draft.ts:527`), while the page counts active only.
- Also: the person's confirmed account role is ignored by the verdict. `confirmedRole` is passed
  to the classifier only from `apps/api/src/finance/setup-draft-service.ts:95`; the safe-to-spend
  basis omits it (`finance-service.ts:5572-5582`). The setup flow asks "What is it?" for each
  account and the answer does not reach the number it was asked for.
- Fix: one function in `packages/domain`, one basis, used by glance, page, setup, position and
  MCP. Pass `confirmedRole` everywhere. Section 4.3.

**L5. Recurring detection manufactures bills and cannot follow a renamed payer.**
- Evidence: three dates whose average gap fits a band make a cadence; regularity is computed but
  not required (`apps/api/src/finance-cashflow.ts:19-47`). Obligations need no amount similarity
  (`finance-service.ts:4059-4172`, delegated). Income streams are keyed on the exact payer string
  (`:3965-3967`), and an active stream past its expected date raises an alert that clears only
  when the stream stops being overdue (`:4336-4350`).
- Production: about forty inferred obligations need review, most of them occasional restaurant
  visits; an employer's change of payroll processor produced a second income stream while the
  first stays "missing" indefinitely.
- Note: #484 (Dec 7, merged, not deployed) withdraws inferred items made mostly of everyday
  categories. That treats the symptom for food; the cadence rule is unchanged.
- Fix: section 4.7.

**L6. "Health" does not measure health.**
- Evidence: confidence is account freshness only; `missingInputs.push("account_roles")` is
  unconditional and `trend` is always `"unknown"` (`apps/api/src/finance-health.ts:51`, `:91`).
  Ledger health is seven counts with no correctness check (`finance-service.ts:9901-9946`).
- Fix: section 5.

**L7. Budget and carry-over have nothing to stand on.**
- Evidence: production has no budget start and no approved budget for the month; carry-over
  rebuilds from approved budgets only
  (`apps/api/src/finance/budget-rollover-service.ts:108-190`, delegated), so there is no chain.
  Closes are recomputed on every read, so a later recategorisation changes an earlier month
  (`docs/product/finance-workspace-plan.md:136-138`). Any income not categorised as income or
  transfer is subtracted from spending as a refund (`finance-service.ts:572-583`, delegated), so
  an unresolved inbound transfer lowers "spent".
- Fix: section 4.4.

**L8. The saved agent guidance is stale and contradicts current policy.**
- Evidence (production): the active Finance guidance is version 5 from August 17. It calls the
  product by its former name throughout, states that the agent is read-only and that every change
  is the person's to make, and quotes backlog counts from August. The account now has
  `reviewBypassEnabled: true` and the connected agent holds `finances:write` and
  `finances:execute`. The host prompt in use is template version 3 of 5 (`upgradeAvailable: true`)
  and tells the agent to apply prepared changes "including budgets" without individual approval.
- Impact: the agent is told two opposite things about its own authority, in the two documents it
  reads first. The repository contains no occurrence of the former name (grep verified), so this is
  data drift, not code.
- Fix: guidance carries a `reviewAt`; maintenance preflight flags guidance older than 60 days or
  inconsistent with current scopes and proposes a refreshed draft. Reissue the host prompt when
  the template version changes.

**L9. Finance knowledge is not scoped.**
- Evidence (production): `search_user_knowledge` with `workspace: "finances"` returned twenty
  records about music, fragrance, food and social life before reaching one Finance record. Every
  record has `scope.workspace: null` and all six purposes.
- Impact: Finance facts the person stated (routine, institutions, an unlinked bank) are not
  retrievable as Finance facts, and unrelated sensitive memory is returned to a Finance query.
- Fix: the workspace filter must match on scope or tag, never return unscoped records first; the
  memory import should tag by topic. Durable merchant and payer facts move out of free-text
  guidance into typed knowledge the classifier reads.

### 3.3 UX

**U1. Four places show what is waiting on you.** "Needs you" on Overview
(`apps/mobile/src/features/finances/needs-you.tsx:33-67`), `/finances/decisions` reading the same
query key, a second "Needs you" on Accounts (`accounts.tsx:161`), and
`/finance-reviews?view=backlog|history|checks|batches|period` (`reviews.tsx:21-33`). Fix: one list,
one count; the rest become filters of it.

**U2. Seven setup surfaces ask overlapping questions.** Onboarding readiness, guided-setup context,
setup draft, the `setup_finances` interview, budget start, baseline qualification and opening
position (sub-audit section 5). Income and payday are asked in four places, bills in three, account
scope in three. Production shows the result: take-home, reserves and goals are answered, debts and
obligations are "unreviewed", `completedAt` is null and revision is 0. Fix: section 4.2.

**U3. Setup asks the person to check the machine's work item by item.** "N accounts found. All
right?" then "Check each one" with "What is it?", "Inside which account?", "What's this card for?"
per account (`setup-accounts.tsx:140-141`, `:427-457`); "Is this your pay?", "N bills found. All
correct?" (`setup-flow.tsx:488`, `:534`). For an account list of this size that is dozens of taps,
against a stated target of five. Fix: infer, show one summary screen with only the uncertain rows
expanded, and accept silence as agreement.

**U4. People are asked to type machine formats.** Month as `2026-12`
(`budget-plan-editor.tsx:200`), "Enter a timezone such as America/New_York" and ISO dates
(`cashflow-rules.ts:160-164`), "Enter the deadline as a date such as 2028-03-01"
(`goal-editor.tsx:258`), and a free-text "category label" bound to `legacyCategory`
(`budget-plan-editor.tsx:495-499`). Fix: pickers, and the device's timezone.

**U5. Generic server copy.** "A transaction needs your input" / "nohmi needs one answer before it
can resolve this item safely." (`apps/api/src/finance/presentation-service.ts:212-213`); "Please
provide the missing Finance evidence before this change is applied." with no choices
(`apps/api/src/finance-action-service.ts:452`). The second is addressed to the agent but stored as
a question for the account; `e8b7e7b3` hid it on iPhone, the API still returns four of them.
Fix: agent-facing prerequisites are a different type from person-facing questions and never share
a list.

**U6. Dead and duplicate screens.**
- Mobile: redirect-only stubs with no inbound links `(workspaces)/finances/manage.tsx`,
  `money.tsx`, `planning.tsx`; `app/finances/messages.tsx` ("Legacy bookmark");
  `features/finances/overview-metric.tsx` has no importers; `chat.tsx` and `assistant.tsx` are
  separate screens for one conversation; two profile editors (`setup-about.tsx`,
  `features/settings/finance-settings.tsx:299`); seven budget editing surfaces.
- Web: `/finances/review` and `/finances/review/legacy` (the 3,526-line `page.tsx`, still linked
  from `review-page.tsx:266`); an unreachable `section === "budgets"` implementation behind a
  redirect (`workspace-page.tsx:71-72`); `bento-section.tsx`, `cashflow-timeline.tsx`,
  `inbox-list.tsx`, `setup-answer-fields.tsx` imported only by tests and the design catalog;
  18 declared sections, 11 in navigation.
- Web has no guided setup, glance or carry-over at all (zero calls to those endpoints).
- Fix: delete in the PRs that replace them (section 6, steps 11 and 12).

**U7. Deferred writes create more approvals.** Changing payday or a forecast item answers "It waits
for your approval in Needs you." (`payday.tsx:218`, `forecast.tsx:142`). The person made the
change; asking them to approve their own edit is work the product invented. Fix: a person's own
edit applies immediately with Undo.

### 3.4 Docs and contract drift

**D1. Three sources disagree on whether an agent may approve a budget.**
`docs/product/finance-workspace-plan.md:219-225` and NOH-195: budget changes always need the
person's approval of the exact proposal, and bypass cannot substitute.
`docs/design/pages/finances.md:396-397`: review bypass "supplies standing approval for all Finance
application approval gates, including budget activation". The production host prompt follows the
second. Fix: decide once (recommendation: budgets and anything touching protected lines always
need the person; bookkeeping does not), state it in the MVP spec, delete the other sentence, and
enforce it in `workspace-execution.ts`.

**D2. The implementation log is behind `main`.** Glance, Mail account search and rollover are
headed "(not merged)" (`docs/product/implementation-log.md:3`, `:22`, `:37`) and are merged
(#510, #486, #488). The MVP spec says the Mac widget is "not built"
(`finance-workspace-plan.md:365`); #512 merged it. Fix: the log records `merged` and `released`
as separate dated facts taken from git and the deploy controller.

**D3. The MVP spec and the new MVP epic contradict each other.** The spec keeps manual accounts and
imports first-class and requires both Codex and Claude plus SMS at launch
(`finance-workspace-plan.md:84-86`, `:97-99`). NOH-195 "supersedes the plan in NOH-18", removes
manual entry (NOH-197) and defines done as a verdict, setup in five taps and three testers. The
repository's canonical document still describes the superseded plan; NOH-196 "Write the Finances
MVP spec" is in Backlog while its children are being built. Fix: write NOH-196 first, as a
replacement of `finance-workspace-plan.md`, not an addition.

**D4. `AGENTS.md` names the wrong Linear workspace.** It says the repository belongs to the Nohmi
project in the Cooper Sullivan workspace. Active work, code comments and docs use `NOH-*` IDs from
the `nohmi` workspace; the Finance spec's tracker link still points at COO-45.

**D5. Target and shipped are mixed in one section.** F8 states rules in the present tense, then
"Shipped. See the log", then lists what is not built. "Reading is not side-effect free" (a GET that
writes, `finance-workspace-plan.md:359-362`) is documented rather than fixed.

**D6. The stewardship contract promises verification that does not exist.** Master design: the
maintenance turn "reconciles ... a selected period" and acts as "auditor"
(`docs/product/master-design.md:463-467`). The code's `reconcile` stage pairs exact transfers only
and the `verify` stage checks freshness and duplicate actions. No balance is ever checked.

### 3.5 Linear hygiene

- **Two workspaces, duplicated open issues.** The `coopersully` issues were copied to `nohmi` on
  Dec 3 (COO-155 and NOH-34, COO-153 and NOH-32, COO-192 and NOH-47, COO-45 and NOH-18, and
  others). Both copies remain In Progress. The old workspace is at its issue limit.
- **Nearly everything is In Progress.** Of roughly 70 Finance-related issues in each workspace,
  almost all are In Progress with no priority, including epics untouched since September
  (COO-13, COO-48). In Progress has stopped carrying information.
- **Two production alarms are unowned.** COO-15 (Urgent) and COO-20 (High), Todo since September 9.
- **NOH-32 is a log, not an issue.** Its description is a running journal of six checkpoints; the
  outcome it names (backlog reconciled, budget approved) is further away now than when it opened.
- **Superseded parents are open.** NOH-18 is superseded by NOH-195 by NOH-195's own text and is
  still In Progress with In Progress children (NOH-87, NOH-88, NOH-90 to NOH-94).
- **Work ahead of its spec.** NOH-249 to NOH-257 (setup) are In Progress under NOH-216, which is
  in Backlog under NOH-195, which is Todo, while NOH-196 (the spec) is in Backlog.
- **No issue for the stuck loop.** Nothing in either workspace says "Finance maintenance has been
  blocked since August". NOH-97 and NOH-94 ("validate the scheduled cycle") are In Progress.
- Suggested cleanup once issue creation is possible: archive the `coopersully` copies; close
  NOH-18's tree into NOH-195; one new bug for B1; move anything not touched in 30 days to Backlog.

## 4. Rethought logic

### 4.1 Who decides what

| Kind of decision | Today | Proposed |
| --- | --- | --- |
| Internal transfer with proof (4.6) | Person only | Agent, automatically, undoable |
| Category at or above merchant threshold | Agent with bypass, threshold 0.985 | Agent; threshold calibrated from the holdout (5.3) |
| Category below threshold, small amount | Question per transaction | Agent picks the most likely, marks it "assumed", includes it in the weekly digest; no question |
| Category below threshold, material | Question, free text | Question with a proposed answer and two alternatives |
| Recurring bill or pay stream found | `needs_review`, person confirms each | Agent activates when the evidence test passes (4.7); person sees a summary |
| Merchant rule ("always") | Person only | Agent after three consistent confirmations; person can revoke |
| Duplicate account, certain match | Person only | Agent (NOH-227) |
| Budget activation or change, reserve or goal reduction | Disputed (D1) | Person, exact proposal, always |
| Money movement, payment, trade | Never | Never |

"Material" is defined by effect on the verdict, not by a fixed amount: an item is material when
its plausible alternative classifications would move left-to-spend or a budget line by more than
the person's tolerance (default: 1% of a pay period's take-home, or enough to flip a line from
under to over). Everything else is decided, labelled and reversible.

This is the behavioural-economics point: every question spends attention, and the person has
already shown the price. Three months of unanswered questions is the measurement.

### 4.2 Setup

One flow, one stored state, replacing the seven surfaces.

1. **Connect.** One bank sign-in per institution. Duplicates merge silently.
2. **nohmi works.** It classifies accounts, pairs transfers across the whole history, finds pay
   and bills, and reconciles each account to its balance. This takes as long as it takes; the
   person can leave.
3. **One screen: "Here is what I found."** Pay (cadence and amount), fixed bills, accounts grouped
   as spending, reserves, debt and investments, with only the uncertain rows open. Each row has
   one tap to correct. Silence is agreement.
4. **Verdict.** "You're okay until payday" or "Can't tell yet, because ...". Setup is complete when
   a verdict can be produced, not when a form is finished.
5. **Later, in context.** Goals, household, home, tax location and a budget are asked when a
   feature first needs them, not before the first verdict.

The planner's contribution (range): a first meeting establishes cash flow and obligations before
goals. Everything else is discovery over time. `setup_finances`, onboarding readiness, budget
start, baseline qualification and opening position become internal states of this one flow or are
removed; opening position is replaced by balance anchors captured at every sync (5.1).

### 4.3 The verdict

One function, `packages/domain/src/finance/glance.ts`, is the only place the answer is computed.

- **Basis.** Spending accounts by confirmed role, else inferred. Reserves, vaults, tax and giving
  envelopes, joint accounts whose ownership is not confirmed, and investments are never spendable.
  The person's source notes already say this for the real account; today they are prose the
  classifier does not read.
- **Formula.** Lowest projected spending balance between now and the next pay, after confirmed
  bills, the card statement due in the window, and a variable-spend allowance taken from the
  person's own recent spending pace (a range, not a point).
- **Gate.** A number is shown only when the spending accounts reconcile (5.1), are current, and
  have no unresolved material items. Otherwise "Can't tell", with the single action that would
  fix it.
- **Honesty.** Show a range when the backtest (5.2) says the forecast is loose. Say which
  assumption carries the answer.
- **One push** when the state flips, with the reason.
- Reading the glance must not write. Record verdict changes when inputs change (sync, resolution),
  not on GET.

### 4.4 Budget and carry-over

The job, in verbs: help him decide what he can safely spend before payday, and tell him early when
a line will not last.

- **The agent drafts the first budget** from twelve months of settled spending: fixed lines from
  confirmed bills, flexible lines from medians, set-asides for yearly bills, and the person's
  existing envelopes mapped to lines. The person approves one proposal.
- **Pace is per pay period**, because that is the question asked ("before payday"), with the
  month as the accounting period.
- **Closes are stored**, immutable, with the ledger revision they were computed from. A later
  recategorisation creates a superseding close and says what changed. This replaces recompute on
  read.
- **Carry-over** keeps the shipped rules (`packages/domain/src/finance/rollover.ts`), which are
  sound. Add: a close cannot be issued while material items in that month are open; it is issued
  as provisional and says so.
- **Month-end is a proposal**, prepared by the agent on the first of the month: what carried,
  what ran over and which line gave way, and next month's draft. One approval.
- **Without a budget** the verdict still works; budget lines are simply absent. A budget is never
  a precondition for being told you are okay.

### 4.5 Categorisation and "Needs you"

- **Group by merchant, not transaction.** One question settles every charge at that merchant and
  creates the rule.
- **Use the evidence nohmi already holds.** Receipts in Mail, calendar location on the day, the
  card's stated purpose, the person's stated facts. The forensic accountant's method is
  corroboration from independent sources before asking the client.
- **Propose, do not interrogate.** "Groceries at the market near home, 14 charges. Right?" with
  Yes, a second option, and Other. Never "What did this represent?".
- **A question budget.** At most three open questions at a time, ranked by effect on the verdict.
  The rest are decided as assumed.
- **Questions expire.** After 14 days unanswered, the agent applies its best assumption, labels it,
  and stops asking. A purchase of a few dollars never outlives the month it happened in.
- **An answer closes the item** in the same turn (L3).
- **Agent prerequisites are not questions.** "Provide the missing evidence" items go to the run
  log.
- **Weekly digest instead of a queue.** "This week I decided 41 things. Three I was least sure
  of:" with one tap to correct each. Corrections are the training signal (5.3).

### 4.6 Transfers

Replace "unique exact pair or ask" with a reconciliation engineer's matching ladder. Each rung
records its proof.

1. **Exact pair**: equal and opposite, own accounts, within three days. If several candidates
   tie (same amount on the same day), match in date order; ties between identical legs are
   interchangeable and need no person.
2. **Known route**: the pair repeats a route already confirmed (pay account to an envelope every
   payday; checking to the card issuer). Learned once per route, not per transaction.
3. **One-to-many**: one outflow equals the sum of several inflows the same day (payday fan-out),
   or the reverse.
4. **Counterparty identity**: the description carries the other own account's name or mask.
5. **Card payment**: issuer payment credit on the card equals the debit on the paying account.
6. **Balance proof**: after treating the pair as a transfer, both accounts reconcile to their
   reported balances (5.1). This is the outside judge that makes automatic confirmation safe.
7. **One-sided**: the other side is an account nohmi cannot see (an unlinked bank, a wallet). Ask
   once per counterparty, then remember.

Only rung 7 and real leftovers reach the person. Until resolved, a candidate is **excluded** from
income and spending and reported as "unclassified movement", never counted by provider direction.
Run the ladder once across the existing backlog as a previewed batch with undo.

### 4.7 Recurring bills and pay

- **Evidence test for a bill**: at least three occurrences, regular spacing (the `regular` flag the
  code computes and ignores), amounts within tolerance or a known variable-bill category, and a
  merchant that is not everyday spending. Then it is active without asking.
- **Payer identity, not payer string.** Link streams by amount and cadence continuity, deposit
  account and provider counterparty ID. When a stream stops and another starts within a cycle with
  matching cadence and similar amount, treat it as a rename, carry the history, and tell the
  person once.
- **Missing pay** alerts once, then resolves itself when a matching deposit arrives under any
  name, or after two missed cycles asks one question.
- **Changes are the product.** "Your storage bill rose", "This subscription has not charged in two
  months, should I stop expecting it?" are the useful recurring outputs; confirming forty rows is
  not.
- A person's own edit to pay or a bill applies immediately (U7).

### 4.8 Maintenance and automations

- **Stages by outcome**: sync, merge duplicates, match transfers, reconcile to balance, classify,
  detect recurring, compute verdict, verify, publish digest. Each stage is per account and
  independent; one blocked account never stops the others.
- **No terminal "blocked" without a person-readable repair** delivered to Today, with an owner
  (person, agent or operator) and an age.
- **Loop health is progress**: items closed, days since last settled run, reconciliation state.
  The host schedule's own health stays, as a separate fact.
- **Rulebook changes do not kill runs.** A run that finds a newer rulebook restarts at the next
  stage boundary instead of failing terminally (the August 17 failure).
- **Guidance and prompt freshness** are checked in preflight (L8).
- **Durable workflow without the human as bottleneck (altitude)**: the agent works the whole
  backlog in bounded batches every run, not ten decisions per call waiting on a person
  (`apps/mcp/src/tools/finance-review-backlog.ts:50,80`).

## 5. Verification: how the agent proves its work

The rule: the model does not grade itself. Each check below has a judge outside the agent.

**5.1 Balance reconciliation (judge: the bank).** Store a balance snapshot per account at every
sync (there is no balance-history table today; `finance_balance_inclusions` is unrelated). For
each account and each pair of snapshots: `earlier balance + sum of settled transactions between =
later balance`. A break is localised to the smallest window and reported as "this account is off
by X between two dates", which points at a missing transaction, a duplicate, or a pending
replacement. Ledger health becomes: accounts reconciled, accounts broken (with window), accounts
unverifiable (balance-only). The verdict gate reads this.

**5.2 Forecast backtest (judge: what actually happened).** Store each verdict's inputs and
prediction: lowest projected balance and date. After the pay period ends, score it against the
realised lowest balance. Report hit rate for "okay", mean error, and bias. Use the error
distribution to set the range shown in 4.3. Replay the last twelve months once to start with a
baseline rather than waiting a year.

**5.3 Categorisation holdout (judge: the person, sampled).** Each week, sample a handful of
auto-decided transactions, stratified by confidence, into the digest for one-tap confirm or
correct. Accuracy by confidence band is the calibration curve; the auto-apply threshold follows
the curve instead of a constant. Every unsolicited correction also counts. Publish: accuracy,
corrections per hundred decisions, and the merchants that cause them.

**5.4 Transfer conservation (judge: arithmetic).** Across all own accounts in a period, matched
transfers sum to zero, and `total change in balances = income - spending + market change +
unclassified`. A non-zero residual means something is misclassified, and it names the amount.

**5.5 Independent challenger (judge: a second agent with no stake).** The existing ledger
challenge (`packages/domain/src/finance-maintenance.ts:508-521`) is the right shape. Change what it
receives: the raw ledger and balances, not the first agent's conclusions, and require it to find
at least the seeded errors below.

**5.6 Seeded errors (judge: known answers).** In a fixture tenant, inject known faults (a
duplicated charge, a broken transfer pair, a renamed payer, a mis-signed refund) and require the
maintenance run to find them. Detection rate is a release gate. Fixtures are synthetic; no
production data is used.

**5.7 Replay on the real account, read-only.** Before any of 4.6 or 4.7 ships, run the new matcher
against production history in preview and report: how many of the open movements it resolves, at
which rung, and how many accounts then reconcile. The acceptance number is set before the run.

**5.8 A visible scorecard.** One Finance "trust" view and one MCP read: reconciled accounts,
verdict hit rate, categorisation accuracy, median days to settle, open questions and oldest age,
days since last settled run. These are the targets in section 2. If a number is unknown, it says
unknown.

## 6. Sequenced plan

Small, shippable steps. Each needs its own Nohmi issue before work starts; none could be created
during this audit. Order is by dependency and by how much each unblocks.

**Stop the bleeding**

1. **Auto-merge certain duplicate accounts (NOH-227).**
   Accept: relinking an existing account creates no row; legacy, disconnected and needs-reconnect
   copies are matched; history moves to the surviving row; two distinct cards at one bank with the
   same last four still ask; a one-off resolver runs on deploy and is idempotent.
2. **Blockers are per account, and a blocked run always produces a repair.**
   Accept: with one blocked account outside planning or superseded by a connected duplicate, a run
   completes on the rest; a blocked run writes one attention item with owner and action; no
   `operator` recovery remains without a runbook entry; integration test covers both.
3. **Outcome-based loop health.**
   Accept: status reports `lastSettledAt` and `stalled` after 48 hours without a settled run;
   Today shows it; schedule invocation health is reported separately; a fixture with daily
   invocations and a blocked run reads `stalled`.
4. **Capabilities read; remove 404 guessing.**
   Accept: `GET /v1/capabilities` returns release SHA and feature keys; mobile gates glance, setup
   draft, mail-account search and rollover on keys; the four catches and the message string match
   are deleted; a missing route returns `route_not_found`, distinct from a missing record;
   `read-failure.ts` shows "needs a newer release" only for a missing capability; setup does not
   auto-open when its capability is absent.
5. **Deploy `main` on merge and add a deployed-contract test.**
   Accept: the controller deploys each green `main`; CI runs the mobile client's read schemas
   against the last released API and fails on a non-additive change; COO-15 and COO-20 are
   re-verified and closed or reproduced.

**Make the numbers true**

6. **Balance snapshots and per-account reconciliation (5.1).**
   Accept: a snapshot row per account per sync; ledger health reports reconciled, broken with
   window, and unverifiable; property tests over synthetic ledgers with injected gaps find the gap
   window; no production figure appears in logs.
7. **Unresolved movements are excluded, not counted.**
   Accept: a `candidate` transfer adds to neither income nor spending in recognition, pace, budget
   status or the refund subtraction; a separate "unclassified movement" total is exposed; tests
   show totals unchanged when a candidate is later matched.
8. **Transfer matching ladder, preview first (4.6, 5.7).**
   Accept: rungs 1 to 6 implemented in `packages/domain` with a proof record per match; agent may
   confirm a match that carries balance proof; a previewed batch over the existing backlog reports
   counts per rung before anything is applied; execute is resumable and undoable; pre-registered
   target: 95% of historical candidates resolved without a person.
9. **One verdict function, gated on reconciliation (4.3).**
   Accept: glance, Finances page, setup and MCP call one domain function; `confirmedRole` is
   honoured everywhere; the three variants are deleted; verdict is `cant_tell` with a single
   repair action when a spending account is unreconciled; glance GET performs no write.

**Ask less**

10. **Materiality, grouping, expiry and closing answers (4.5).**
    Accept: questions are per merchant; at most three open; items below the materiality bound are
    decided and labelled `assumed`; unanswered questions resolve to the best assumption after 14
    days; a free-text answer closes or names what is missing in the same request; agent
    prerequisites no longer appear in `list_finance_questions`; every prompt carries a proposed
    answer; the two generic strings are gone from the API.
11. **One "Needs you".**
    Accept: one list and one count across Overview, Accounts, decisions and reviews on mobile;
    the web legacy review route and the unreachable budgets section are deleted; mobile stubs
    `manage`, `money`, `planning`, `messages` and `overview-metric.tsx` are deleted; navigation
    tests pass.
12. **One setup (4.2).**
    Accept: one stored setup state; complete when a verdict exists; one summary screen with only
    uncertain rows open; no question asked twice across setup, profile and settings; the
    superseded flows and their MCP tools are removed or return the unified state; measured on a
    fixture tenant: one sign-in and five taps or fewer to a verdict.
13. **Recurring by evidence; payer continuity (4.7).**
    Accept: an obligation requires regular spacing and amount tolerance; an income stream survives
    a payer rename in a fixture and raises no missing-pay alert; a person's edit to pay or a bill
    applies immediately with Undo; per-user rules replace the hard-coded regexes (B6).

**Prove it, then plan**

14. **Forecast backtest and scorecard (5.2, 5.8).**
    Accept: each verdict stores its prediction; a job scores it after the period; twelve months
    replayed; one trust view and one MCP read expose the section 2 targets, each `unknown` when
    not measured.
15. **Weekly digest with calibration sample (5.3).**
    Accept: digest lists decisions made, assumptions, and a stratified sample for one-tap
    correction; accuracy by confidence band is stored; the auto-apply threshold is read from the
    curve; delivered through Sonner-compliant surfaces only.
16. **Stored closes and agent-drafted budget (4.4).**
    Accept: closes are immutable with a superseding record on change; first budget is one proposal
    built from history and existing envelopes; month-end arrives as one proposal; budget changes
    require the person in every channel (D1 decided and enforced in `workspace-execution.ts`).
17. **Guidance and knowledge hygiene (L8, L9).**
    Accept: guidance has `reviewAt` and a preflight staleness check; host prompt reissues on
    template change; the Finance knowledge filter returns only Finance-scoped or Finance-tagged
    records; merchant and payer facts are typed knowledge the classifier reads.
18. **Documents and Linear tell one story.**
    Accept: NOH-196 replaces `finance-workspace-plan.md`; `finances.md` and the spec agree on
    budget approval; the implementation log records merged and released separately; `AGENTS.md`
    names the workspace actually in use; duplicate `COO-*` issues are archived and NOH-18's tree
    is folded into NOH-195.

### Status after the December 9 pass

One branch worked through the plan. "Done" means the acceptance below is met in code and tests;
"Partly" names what is still missing. Nothing here has run in production yet.

| Step | State | What shipped, and what did not |
| --- | --- | --- |
| 1 | Partly | Certain duplicates are superseded automatically and leave planning. History stays on the old row rather than moving. |
| 2 | Done | Blockers are per account; a blocked run leaves one Today repair. |
| 3 | Done | Status reports `lastSettledAt` and `stalled` after 48 hours; Today shows it. |
| 4 | Done | `GET /v1/capabilities`, `route_not_found`, and the app gates on keys. |
| 5 | Partly | Released capability keys may only grow, and a script checks a live origin. Deploy-on-merge is not changed. |
| 6 | Done | Balance snapshot per account per sync; ledger health reports reconciled, broken or unverifiable. |
| 7 | Done | Candidate transfers count as neither income nor spending; `unclassifiedMovementCents` is exposed. |
| 8 | Partly | Four rungs (exact pair, known route, counterparty, one-to-many) with a per-rung preview. No balance-proof rung, no agent confirmation, and execution is not batched or undoable. |
| 9 | Partly | Confirmed roles honoured; `cant_tell` when a spending account does not reconcile; the glance GET no longer writes. Setup still counts bills needing review, and the three variants are not merged. |
| 10 | Partly | Three merchant groups at a time; small or 14-day-old ones become labelled assumptions; prompts carry a proposed answer. Free-text closing and splitting agent prerequisites out are not done. |
| 11 | Partly | iPhone stubs deleted. The web legacy review is still linked from contextual questions; Finance messages keeps legacy bookmarks; one list is not unified. |
| 12 | Not started | One setup needs its own change. |
| 13 | Partly | Bills need regular spacing and steady amounts; pay follows a renamed payer. Per-user rules do not yet replace the regexes. |
| 14 | Partly | Each verdict's prediction is stored and scored after payday; ledger health shows the scorecard. No twelve-month replay. |
| 15 | Not started | Weekly digest and calibration. |
| 16 | Partly | D1 decided: only the person approves a budget, in every channel. Stored closes and the drafted first budget are not done. |
| 17 | Partly | Finance searches rank Finance-scoped or tagged records first; guidance reports `reviewAt` and `stale` after 60 days. Host prompt reissue and typed merchant facts are not done. |
| 18 | Partly | `finances.md` and the spec agree on budget approval; this table and the log record the pass. Linear clean-up is blocked by the workspace issue limit. |

### What I did not verify

- Host-side behaviour of the scheduled routine (transcripts were not read); the claim that it
  stops at the blocked run is inferred from run history.
- Whether a Dec 5 server rejects or ignores the new account fields on `PATCH` (B4 write drift).
- About 109 of the 117 mobile Finance client methods were matched to routes by diff, not one by
  one.
- Web and desktop were audited by file and importer search, not by running them.
- No simulator or browser session was run; UX findings come from code and copy.
