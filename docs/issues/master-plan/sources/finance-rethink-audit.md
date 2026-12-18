# Finance rethink audit

> Historical proposal. No permission to automate, change a budget or operate on live records. Use [the reconciliation decision](product.md#finances) and F1–F4 for current scope. [Original revision](https://github.com/coopersully/personal-os/blob/6dc22eaff22daccecb78d5a5587be9b697417f8f/docs/product/plans/finance-rethink-audit.md) · [Source register](README.md)

The [December 9 audit](https://github.com/coopersully/personal-os/blob/114c1289428ed937c8dfc2ab86f393ac8a214b2d/docs/product/plans/finance-rethink-audit.md)
records the original observations and proposals. The [December 12 checklist](https://github.com/coopersully/personal-os/blob/6dc22eaff22daccecb78d5a5587be9b697417f8f/docs/issues/pr-533-finance-accuracy.md)
supersedes its delivery claims. The design below describes targets. Actual delivery is tracked per draft.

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
| Duplicate account, certain match | Person only | Account identity workstream |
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
days since last settled run. Compare these measures with the targets in the [December 9 audit, section 2](https://github.com/coopersully/personal-os/blob/114c1289428ed937c8dfc2ab86f393ac8a214b2d/docs/product/plans/finance-rethink-audit.md#2-what-finance-should-own-the-outcome-in-verbs). If a number is unknown, it says
unknown.

## 6. Sequenced plan

Use the Markdown checklist for ownership and dependencies.

**Stop the bleeding**

1. **Auto-merge certain duplicate accounts.**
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
   against the last released API and fails on a non-additive change. Reproduce older compatibility failures.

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
    replayed; one trust view and one MCP read expose the targets from the [December 9 audit, section 2](https://github.com/coopersully/personal-os/blob/114c1289428ed937c8dfc2ab86f393ac8a214b2d/docs/product/plans/finance-rethink-audit.md#2-what-finance-should-own-the-outcome-in-verbs), each `unknown` when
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
18. **Keep the design and delivery record aligned.**
    Accept: the Finance page and workspace plan agree on approval, and the implementation log
    distinguishes draft, merge and release. Use the Markdown checklist for outstanding work.
