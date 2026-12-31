# Finance MVP specification

Apply the [approved December 18 defaults](../knowledge/workspaces/finances.md#accepted-defaults--december-18)
for irregular income, rollover, review, visibility of notes and report-only insights.
The original monthly MVP below describes the starting scope. Weekly and paycheck budgets
share the same rolling forecast and evidence rules.

**December revision.** Follow the [Finances decisions](../knowledge/workspaces/finances.md#decided)
for new setup and the [approval policy](../design/pages/finances.md#accepted-direction-approvals-and-finance-activity)
for execution. Synced accounts establish balances and posted activity. Existing manual accounts
and imports below describe compatibility and historical calculations. Preserve their provenance,
corrections and export. No new CSV/OFX intake or manual ledger is required. Keep historical
evidence separate from current bank coverage.

The [Finance reliability specification](../implementation/specs/2026-12-11-finance-reliability.md) defines the target for the [workspace audit](finance-workspace-audit.md). Its [verification plan](../implementation/plans/2026-12-11-finance-reliability.md) covers the rollout and recovery tests.

> October 18 Finance experience revision: the consolidated [design](../implementation/specs/2026-10-18-finance-experience-design.md)
> and [implementation plan](../implementation/plans/2026-10-18-finance-experience.md) define the target for setup,
> Spending, Chat, Automations, Activity, and manual workflow coverage. They supersede conflicting
> earlier targets below, including ungated setup and agent budget self-approval. This is not a
> declaration that the redesigned experience has shipped.

- Status: Approved by Cooper on 2026-09-14 ("It looks good, proceed."). Approval authorizes the planned rollout; it does not establish shipped capability.
- Baseline inspected: `origin/main` at `3d3306608c4b6f729d0c93e4e887dae2ba930d2d`, 2026-09-13.
- Planning owner: the Finance orchestration task; implementation belongs to separate workstream tasks.
- Tracker: [COO-45](https://linear.app/coopersully/issue/COO-45/plan-and-coordinate-the-complete-finance-mvp).
- Delivery: [implementation plan](../implementation/plans/2026-09-13-finance-mvp.md) and
  [execution prompts](../implementation/plans/finance-mvp-handoffs.md).

## 1. Product outcome

A new user can connect financial accounts, understand their financial position, establish a realistic
plan, and let an authorized agent keep records and the plan current. The user answers only questions
that require their judgment, through the app or SMS, and can always inspect or correct the result.
Periodic reviews explain progress, risk, uncertainty and useful next decisions.

Financial resilience, wealth building and quality of life are the objective. Lower spending alone
is not success. A recommendation must explain its relationship to an obligation, reserve, debt,
goal or stated priority; it must not moralize about a category or assume every user wants the same
tradeoff. Better bookkeeping is necessary but does not by itself constitute the Finance MVP.

This specification narrows the larger [master design](master-design.md#67-finances),
[workspace contract](workspaces.md#finances), [stewardship doctrine](workspace-stewardship.md),
[User Knowledge contract](user-knowledge.md), and [Texting contract](texting-operations.md).
Those remain canonical target contracts. This document replaces the earlier branch-oriented lane
proposal; the current review changes are one prerequisite, not the organizing center of the MVP.

## Finance intelligence and visual exploration

Accepted product direction, October 18: Finances is an automated financial assistant with a strong
analytical foundation. It turns the financial records and relevant context the person has entrusted
to nohmi into understanding, visual exploration, evidence-backed forecasts, and useful choices.
Bookkeeping is the foundation, not the end product. Manual operation remains supported; authorized
agent maintenance is the intended experience that keeps the financial picture current.

Maximize the usefulness of available, authorized data rather than the volume of data collected.
Combine transactions, account meaning, income timing, recurring commitments, reimbursement evidence,
goals, priorities, and prior answers when they serve the person's purpose. Reuse known answers;
request additional context only when its benefit is concrete, explain that benefit, and distinguish
user-confirmed facts from inferred or uncertain information. Follow the User Knowledge contract for
purpose, consent, retention, correction, and cross-workspace access. Context never grants authority.

The user should be able to move through four levels of understanding:

1. **Observe:** see where money went, what remains owed, and what is coming next through clear visuals
   linked to exact records. Bubbles, lists, trends, rhythm, timelines, and journeys offer different
   perspectives on the same financial evidence, not competing totals.
2. **Understand:** identify changes, recurring commitments, and contributions to a result. Explanations
   distinguish supported relationships from hypotheses; correlation is not a causal finding.
3. **Explore:** change explicit hypothetical assumptions and compare options, timing, or goal progress
   without changing the actual budget, account balances, or recorded contributions.
4. **Decide and follow through:** an agent prepares useful proposals, asks only questions that need the
   person, and carries authorized work through to a verified result. Budget activation and changes
   require approval of the exact revision under the current policy. Activity links important outcomes to their supporting records,
   conversation excerpts, and approval evidence.

Forecasts must expose their horizon, source freshness, coverage, assumptions, and limitations.
Use intervals only when a defensible method supports them; do not invent statistical confidence,
affordability guarantees, or precise dates from incomplete inputs. Favor understandable models whose
outputs can be checked, corrected, and improved through observed outcomes. A schema field's presence
is not evidence that the user's data is populated, current, or sufficient for prediction.

Success is a person who can understand their situation, explore choices, and act with less repetitive
work—not more charts, more questions, or lower spending for its own sake. Every new analytical view
should name the decision or understanding it supports, its evidence requirements, its unavailable
state, and how to inspect or correct the underlying records. The
[Finance experience design](../implementation/specs/2026-10-18-finance-experience-design.md) turns this
motivation into the current planned views and workflows; it does not establish shipped capability.

## 2. Accepted constraints and approved release boundary

### Accepted

- Automatic bookkeeping requires authority and evidence. Owners review budget changes by default.
  Persisted review bypass can supply standing approval only with current write and execute scopes,
  exact prepared revisions and recorded actor and approval provenance. Provider consent remains
  separate. This specification grants no access or authority to move money.
- App and agent operate on the same records. Users can resolve items themselves and provide
  free-form context before or after an event. Corrections survive later maintenance.
- Both Codex and Claude are required at launch. Each needs a separately evidenced unattended
  maintenance and two-way Finance SMS journey after the original agent session ends.
- External hosts own recurring schedules. nohmi owns durable domain state, accepted-work recovery,
  source synchronization, questions, policy and results. Multiple hosts may overlap safely.
- Venmo-specific access must work automatically after connection. No upload or manually maintained
  forwarding fallback. It is optional to release until the [feasibility gate](../engineering/venmo-automatic-access.md)
  proves useful personal-wallet data and ongoing access.
- No money movement, trading, bill payment, tax filing or professional credential claims.
- Every record and operation is tenant isolated. One person's habits never become platform defaults.

### Approved MVP scope

One person's US/USD financial plan with calendar-month category allocations, dated cash-flow
forecast, recurring income/bills, debt visibility, basic savings goals, investment balances and net
worth. Allow review and correction without an agent, a completed budget or SMS.
Explain missing connections and the limits on fresh figures.

Preserve existing supported features rather than remove them to match this boundary. Do not add
new budget modes, FX consolidation, household sharing, investment execution, tax optimization,
full portfolio analytics, semantic memory infrastructure or a general multi-workspace SMS agent
as prerequisites. Account ownership that cannot be established must qualify or exclude affected
aggregates. A joint account is not authority to disclose another person's records.

Budget automation prepares proposals for review under the current policy, including reallocations of existing
resources. New borrowing, reserve withdrawals, increased assumed income, or reduced protected
priorities must remain explicit in those proposals. Different budget modes remain later product
work.

### Monthly rollover

Target: each month closes by the person's own settings, and every screen promises only what that
close does. The settings, with their defaults:

- Flexible spending lines start fresh each month (option: carry over).
- Goal lines and monthly set-asides for yearly or quarterly bills carry over (option: start
  fresh). A set-aside is a spending line marked `setAside`, not a name pattern.
- Anything else left over goes to savings, or to a goal the person picks. A picked goal that is
  gone or no longer active falls back to savings, and the close says so.
- When a month runs over, lines give way lowest priority first: the buffer, then flexible lines,
  then goal lines from low to high priority. Fixed bills, set-asides, debt payments and savings
  without a goal never give way. "Protect goals" keeps goal lines out of it. Nothing is borrowed
  from next month: overrun left uncovered is reported as uncovered. Spending in a category no line
  budgets counts as overrun, listed in the close as "Unbudgeted spending".
- A weekly check-in day (default Sunday) starts the weekly budget pace.

“Spent this month” counts the person’s share of posted and pending purchases and deducts refunds.
A month closes on posted records only. Count a pending purchase’s replacement once in the
month it posts. Deduct each refund in the month the credit posts.

**Current read path.** NOH-256 — Monthly rollover added Finance workspace preferences
(`financeRollover*`, `financeCheckInDay`) on iPhone Settings › Finances and
`update_finance_settings`. The [F3 branch](../issues/master-plan/06-product-completion.md#posted-closes-and-rollover)
uses posted spending in `GET /v1/finances/budget/rollover?month=YYYY-MM`. The route starts from
recorded closes and projects any other month, up to 12 back, from approved budgets and observed
activity. The domain function `projectFinanceRollover` calculates one month. A corrected payment,
category or account statement can change a projection, never a recorded close. Reads never record
a close.

Budget status (`get_finance_budget_status`) includes confirmed carry in remaining room.
Web and mobile use that response for personal spending, provisional carry, currency exclusions
and the observation date. The iPhone Budget card and category page identify the amount and
month carried forward. Monthly maintenance reports the settings and carry. Pace weeks start
on the chosen check-in day.

**Recorded closes.** nohmi closes a finished month by itself. It checks for finished months when
it starts and once a minute, and looks again at a waiting owner at most every six hours, up to
three months back. A month closes when:

- It has an approved budget, and no other blocker remains (below).
- Every account in its scope is proven for the whole month, by a checked statement or by the
  bank's own balances. A balance reported in the ten days before the month, plus every posted
  movement, must equal one reported two to ten days after it, within a cent. The later balance
  must itself be two days old, so the fourth day after month end is the earliest. Manual and
  investment accounts always need a checked statement.
- Every posted purchase has a category. An uncategorized one would count as unbudgeted spending
  and eat into other lines. A person can still close the month with it.
- The month before it is closed. Only the very first close may start fresh, because balances from
  before nohmi connected can't be recovered.

Closing is silent: one activity entry, never a push or a text. The close freezes the approved
version, approver, account selection, priorities, evidence, postings and carry. Later changes to
planning accounts or the timezone never alter it. Records that change afterwards show as changed
since the close, and only an explicit reopen corrects it. Reopening keeps earlier revisions and
recalculates later months' carry with each month's saved inputs.

`GET /v1/finances/budget/close?month=YYYY-MM` (`get_finance_month_close`) returns the state, the
result, every blocker at once, the revisions and how that month's Safe to spend forecasts held up.
`POST` on the same path (`record_finance_month_close`) closes or reopens. An agent needs
`finances:execute` and the owner's review bypass. `startFresh` closes without an earlier unclosed
month's carry.

Budget room, category status, monthly maintenance and the rollover route all read recorded
closes. A month without one stays a projection, and its carry stays provisional while coverage is
incomplete or bill matches are ambiguous. A missing approved month resets the chain. Safe to
spend is cash-based and never adds carry.

Carry follows the goal, recurring obligation or category and its role. A legacy set-aside without
a bill link stays unverified. Legacy category labels alone cannot grant carry to a spending limit.
Carry with no matching line gives way first, then joins the leftover. Within one category,
spending fills bills, flexible lines and then set-asides. A reserve tied to an identified bill
uses the bill’s payments. These are budget allocations. They never move money.

## 3. Current state and the completion gap

Implementation evidence comes from code, migrations, tests, the implementation log and deployed
observations. The inspected source baseline is not a claim that every path works in production.

| Area | Existing foundation | MVP completion work |
| --- | --- | --- |
| Sources | Plaid Item synchronization, selected accounts, manual activity/imports, account semantics and health | Verify new-user connection/reconnect, coverage, duplicates, removal and account meaning; close gaps across UI/API/MCP |
| Ledger | Transactions, economic events, splits, transfers, reimbursement services, merchant rules | One consistent recognition/allocation model across totals, period boundaries, pending replacements, ownership and corrections |
| Financial position | Snapshot, cashflow, wealth and budget projections | Qualify every affected total; separate cash, commitments, pending exposure, protected money, contributions and spending |
| Setup and planning | Resumable setup, versioned profile/budget, goal and recurring models | Expand the current short interview into a useful plan; reconcile profile/planned/observed income and obligations; approve boundaries |
| Questions/context | Canonical cases plus other question/review paths; the separately reviewed COO-46 source slice adds contextual notes and dashboard actions (not yet merged) | Complete unified lifecycle, prospective notes, matching, user correction and narrow reusable knowledge |
| Maintenance | Protocol start/judgment/audit/resume plus older candidate/challenge/settle surfaces | Converge orchestration without losing challenge, authority, fencing or review guarantees; verify honest terminal states |
| Texting | Verified phone, consent, guarded read/send MCP tools, inbound persistence and delivery tracking | Shared notifications, durable inbound processing, work-bound free-form answers, revision-bound approvals and recovery |
| Host operation | External scheduling target and generic agent interfaces | Demonstrate Codex and Claude separately, unattended permissions, continuation, overlapping runs and host availability |
| Review/advice | Period review and planning/report surfaces | One evidence-qualified review tying actuals and forecasts to goals, useful recommendations and unresolved work |

The existing `cooper/finance-review-context` feature slice must be reviewed and landed independently
before dependent tasks assume its notes behavior exists on main. Its previous verification evidence
predates the latest merge; it needs fresh required checks. Do not copy this whole branch into new
implementation tasks.

## 4. User journeys and acceptance requirements

### F1 — Connect and understand coverage

Connect through the normal consent flow, select accounts, confirm purpose/ownership, and see the
first useful result with an honest sync state. Pending, stale, reconnect-required, excluded and
unsupported sources remain visible. Revocation stops future access and data controls have an
explicit outcome. A failed account does not hide useful work on other accounts. The account UI
and agent status agree on freshness, repair owner and which totals are incomplete.

### F2 — Trust the ledger and current position

Recognize an economic event once across provider replays, pending-to-posted replacement, both sides
of a transfer, imports and split allocations. Show gross purchase, received reimbursement and
unmatched remainder separately. A repayment expectation is not cash or income. An investment
contribution moves value between assets; it is not consumption or investment return.

Expose cash balance, posted spending, expected obligations, pending exposure, protected allocations,
debt, investments and net worth as distinct measures. Each carries cutoff, coverage, provenance,
qualification and missing evidence. Budget remaining is not interchangeable with spendable cash.
Do not publish definitive spending capacity when material obligations, ownership or source evidence
are missing. Avoid reserving the same obligation or goal dollar more than once.

Money to spend starts from spending accounts only, decided by one shared rule
(`classifyFinanceSpendingAccounts`). Checking is spending money. Savings, money market, CD, HSA and
bank vaults (Plaid subtype "cash management" on a connection that also has checking) are reserves:
they stay in cash and net worth but never in safe to spend, budget funding or position spendable. A
cash management account with no checking on its connection is counted and named as an assumption;
a synced cash account of unknown type is left out and named. Manual cash accounts count as entered,
and accounts left out of planning stay out.

### F3 — Establish a realistic plan

Progressively ask about income reliability, bills and timing, debt obligations, reserves, goals and
protected quality-of-life priorities. Reuse known answers; mark assumptions for confirmation.
The user can skip unknowns and still bookkeep. A proposed monthly plan distinguishes recurring
income, uncertain future income and exceptional resources. It must balance exact cents and explain
unfunded needs instead of inventing money. Approval records the exact profile and plan revisions.

A first useful plan includes spending categories, obligations, debt minimums, savings/goal
allocations and a buffer when the user chooses one. Goals have a target, optional date/priority and
evidence-backed progress. Planned funding is not proof that money moved or a goal balance grew.

### F4 — Maintain within user boundaries

Maintenance reconciles sources, applies authorized bookkeeping, evaluates the plan, collects
questions, and verifies its result. It can cover outstanding work, a bounded period or an exact
owned target. Repeated invocation resumes compatible work; it never duplicates economic effects.

Budget activation and changes apply only to the exact prepared version. The current
[Finance approval policy](../design/pages/finances.md#accepted-direction-approvals-and-finance-activity)
supersedes the October 18 human-only rule. Without standing approval the owner must approve the
exact change. With persisted review bypass enabled, an agent with current `finances:write`
and `finances:execute` grants can approve that change under the same evidence checks.
Record the actual approver. Preserve the baseline and never silently normalize overspending.
Earlier policy records and already issued host prompts remain immutable history.

A monthly comparison additionally needs an explicit currency, complete account universe, calendar
month and timezone, and stable allocation identity and amounts. Present this review only when that
baseline needs qualification; it is not a global setup requirement. The person confirms the exact
persisted review. Agents may prepare it but cannot confirm it. The resulting snapshot is immutable,
including account membership and category labels, so a later account addition, category rename or
new active plan cannot silently change an earlier comparison. Selected chart accounts and dates do
not narrow the whole-month budget numerator.

Historical confirmation records its own human actor and timestamp alongside the original budget
approval actor and timestamp. A later human confirmation may qualify an existing complete historical
snapshot, including one originally approved by an agent, but must be labelled retrospective; it
never rewrites the old actor or claims that the person approved it at the time. Missing account,
currency, baseline or allocation evidence remains explicitly unavailable with a contextual review
path. A user-confirmed budget currency is a declaration for that baseline, not evidence that unknown
ledger transaction currencies are qualified. The Spending projection must still validate its
numerator's accounting basis, pending/refund treatment, currency and coverage independently.

The person explicitly designates one complete, human-approved baseline for each calendar month.
Changing a policy, replacing a plan, or changing timezone cannot create a second baseline for that
month. Policy terms and saved preview evidence remain immutable history; edits append versions,
and disable/withdraw remain available even when evidence is missing or a preview has expired.
Draft management and saving a hypothetical preview confer no execution authority. Historical
policy limits and previews do not authorize automatic budget changes.

A rule stays inactive until an exact preview exposes matches, non-matches, consequences, conflicts,
authority and disable/recovery. A factual answer, setup completion or bypass alone leaves it inactive. Require a separate
activation command under the execution policy for the exact inspected revision. Read-only agents may explain/propose; mutation execution follows the same domain authority
through every channel. The exact budget approval policy above applies through every channel.

### F5 — Resolve outstanding work once

Show a concise Finance list with a count and a complete review destination. Every question,
approval or user-required repair has one stable domain identity projected into unified Reviews.
Show date, amount, direction, account, useful merchant and why the answer matters. Nearby activity
is context, not proof of a relationship.

Users can type a note, choose a category, split, link, defer or dismiss as allowed by the item.
Answering a question records evidence; resolving an item records an applied outcome. Preserve that
distinction. All surfaces reflect the same lifecycle, including when a manual action races an agent.

Prospective context can exist before any transaction: original text, optional time window, expected
amount/participants, referenced records and revision. Unknown values stay unknown. Suggested matches
retain evidence and confidence; material ambiguity asks the user. Partial reimbursements keep an
unmatched amount; edited, canceled, expired or contradicted expectations cannot silently keep
matching. Expiry ends automatic matching but preserves inspectable history. No universal expiry is
silently imposed on user expectations; setup can propose a user-approved default.

Reusable facts follow the shared typed User Knowledge lifecycle. One-off notes stay with Finance
records. MVP uses bounded structured retrieval and explicit provenance; it does not require
embeddings or unrestricted conversation history. Conflicting facts are disputed rather than last
writer wins. Knowledge can inform recommendations but cannot grant action authority.

### F6 — Text with Codex and Claude during daily maintenance

The [Finance SMS journey](texting-operations.md#finance-mvp-requirement) is a release requirement
for both hosts. Finance emits a typed intent; shared policy applies consent, disclosure, quiet hours,
reminders and deduplication. Texting composes at most three clear items with stable internal message
and proposal bindings. Multi-item messages link to authenticated unified Reviews.

Inbound SMS is durably recorded and claimed. Replies bind to current work; unnumbered answers are
accepted only for one unambiguous active item. Free-form context can start a Finance expectation or
clarify existing work. Receipt acknowledgment reports acceptance, never invented completion.
Uncertain intent asks one question. Unsupported general-domain requests receive an honest response.

A reply after the original agent session ends must reach authorized continuation without a user
copying text into the host. Event-driven continuation is preferred; a host-owned bounded follow-up
schedule is acceptable if measured latency and required host availability are disclosed. The API
keeps pending work and safe recovery when the host is offline, revoked or rate limited. No host
adapter may create new recurring schedules inside nohmi or bypass the external host's controls.

Approved acceptance budget: inbound acknowledgment within 60 seconds and a continuation attempt
within 5 minutes while the configured host is available. These are measured release targets, not a
carrier delivery guarantee. A missed target exposes pending/overdue status and an app recovery path.
Record p50/p95 latency and host usage/cost during trials; idle checks must avoid repeated reasoning
or identical notifications. Dispatch retries cannot duplicate a completed action or trigger storm.

SMS can answer factual questions and approve only an exact unexpired reversible proposal under
channel/domain policy. New budget authority, credentials and stronger approvals use authenticated
app review. A stale or ambiguous yes cannot approve anything.

### F7 — Review and improve finances

The user can inspect a durable periodic review containing cutoff/coverage, completed corrections,
plan versus actuals, cash-flow pressure, debt/goal/wealth progress, unresolved exposure and next
choices. Explain why spending above or below plan matters for that person's stated goals.
Recommendations show evidence, assumptions, tradeoffs and uncertainty. A forecast is not booked
money; net worth changes distinguish contributions, liabilities and valuation where evidence allows.

Provide useful basic recommendations without requiring market feeds. Specialist investment, tax
or jurisdiction-sensitive advice requires separately researched applicability and is not an MVP
promise. Correcting source evidence recomputes current projections; an issued review remains an
immutable snapshot with a superseding review when necessary.

### F8 — Glance: "Am I okay?"

**Target.** A person can tell whether they are okay without opening Finances. Mac and iPhone
widgets and Siri read one small server answer per person. The verdict leads, words come
before numbers, and no number is made up. When nohmi can't tell, it says so and why; it never sends
an old figure as if it were current. The glance carries no account numbers and no list of charges.

The contract is `financeGlanceSchema` in `packages/domain/src/finance/glance.ts`, served by
`GET /v1/finances/glance` (`finances:read`, `Cache-Control: no-store`), the API client's
`getFinanceGlance` and the read-only MCP tool `get_finance_glance`:

| Field | Meaning |
| --- | --- |
| `state`, `headline` | `okay` "You’re okay", `heads_up` "Heads up", `cant_tell` "Can’t tell yet" or `not_set_up` "Set up Finances" |
| `reason`, `reasonCode` | One plain line and its code: `okay`, `short_before_payday`, `no_payday`, `no_balance`, `no_spending_account`, `mixed_currency`, `reconnect_needed`, `syncing`, `not_set_up` |
| `leftToSpend` | The Finances page's Safe to spend until the next payday, or the shortfall when the lowest balance before payday is negative; null whenever the state is not `okay` or `heads_up` |
| `categories` | Up to four flexible lines from the current month's approved budget; spent counts pending charges and subtracts refunds |
| `nextBill` | The next confirmed bill or subscription. When due by payday, covered is whether left-to-spend is not negative; after payday or without an amount it is null |
| `openQuestions` | The Finance attention snapshot's active decisions waiting on the person |
| `goal` | The highest-priority active Finance goal |
| `timeZone` | The person's planning time zone; `untilDate` and `dueDate` are days there. A client without it shows no answer rather than the wrong day |
| `computedAt`, `lastVerdictChange` | When the oldest spending balance behind it was read (a bank account's last sync, a manual account's last edit), and the last stored change of `state` |

Rules:

- Not set up means Finance onboarding is unfinished and no bank was ever connected.
- Left to spend comes from the same basis as the Finances page's Safe to spend
  (`getSafeToSpendBasis`): its spending accounts, manual ones included; the saved next payday,
  else the earliest expected pay; and only active bills. When the forecast's lowest balance
  through payday is not negative, left to spend equals Safe to spend and the glance is okay; below
  zero it is the shortfall and a heads up. No payday, no spending account, a missing balance or
  mixed currencies are can't tell.
- Pay into a spending account sets the payday. When every confirmed paycheck lands in savings, those
  paydays set it instead, and the pay is never counted as money to spend. Payday says so and asks
  no hold questions, because the money is not in checking.
- On payday and for three days after, while the deposit has not matched, the amount runs to today,
  leaves the paycheck out and says it is waiting ("$600 left until your paycheck arrives"). It is
  withheld once a deposit of at least half the paycheck reaches that account unmatched, because the
  balance may already hold it. A longer wait is can't tell.
- Confirming pay says whose it is, not that its schedule was read correctly. When a confirmed payday
  passes unmatched and at least four deposits of the usual size show a steady schedule, nohmi corrects
  the schedule by itself and records the change. Overview and Payday say what changed, with Undo, until
  the next paycheck. Undo restores the earlier schedule, and nohmi never sets that one again by itself. Uneven dates, another amount or pay linked to a
  second source stay with the person. Pay twice a month can arrive five days early or late, because
  early direct deposit skips weekends and holidays.
- A confirmed bill past its date stays reserved, with its original date, until a charge matches it.
  One a whole cycle late withholds the amount.
- An unreviewed regular deposit still withholds the amount when it could be a new job. Bank interest
  and a deposit worth under a tenth of confirmed pay do not: neither is ever counted.
- During setup, if an unreviewed bill or subscription is due by payday, Glance and Forecast
  withhold the amount. Today omits the money line. The setup draft can preview the bill once
  and offers **Review bills** after pay confirmation. Confirming or dismissing it releases the
  hold. A detected charge on a credit card, or one that missed two dates in a row, does not
  withhold anything. After setup, only active bills affect the verdict.
- If the budget chooses a later payday, include earlier confirmed deposits to spending accounts
  on their expected dates. Reserve payments before deposits on the same date. The lowest
  balance from today through the selected payday sets the amount available or the shortfall.
- A planning account whose bank connection failed in a way only reconnecting repairs
  (`syncRecovery = "reconnect"`) makes the glance can't tell ("Chase needs you to sign in again")
  with no amount. An account's own `needs_reauth` status is not enough, because a Plaid link that
  has not finished uses it too. Any connected spending account whose sync is not current is also
  can't tell ("syncing"), with no amount.
- Categories follow the person's `financeGlanceCategoryIds` Finance setting (up to four of their own
  flexible categories) when set, otherwise the largest flexible budgets. Essential and financial
  category groups and subscriptions are fixed lines and never appear. Without an approved budget
  for the month the list is empty.
- Reading is not side-effect free: each read of `GET /v1/finances/glance` or the MCP tool
  `get_finance_glance` stores the verdict in `finance_glance_verdicts`, and a different state
  records the previous state and the change time in the same transaction. A later widget refresh push will key off that
  change; no push is sent yet.

- On a locked iPhone, widgets and Siri give the verdict only, with no amounts or bill names, unless
  the person turns on "Show amounts when locked".
- Siri only reads. "Can I afford this?" always says what is left afterwards or how short it would
  leave the person, never a bare yes or no. Left to spend is the lowest balance before payday, so a
  purchase now lowers it by the whole price. Siri can't move money or change a budget.
- "Finances needs you" asks one question a yes or no settles: is this charge the proposed category?
  It takes the first open one in Finance Inbox order and skips any the person put off for today or
  already left a note on. It asks only what the Inbox shows, at most three questions at a time, so
  putting those off brings up no others. Yes files the charge and No leaves it as it was. Undo shows
  for two minutes unless the answer was undone or replaced elsewhere; if the category changed some
  other way, the server refuses and Undo goes away. Everything else says to open nohmi. No agent
  answers for the person, and no answer moves money.

**Shipped.** See the 2026-12-07 and 2026-12-23 implementation log entries. Mac and iPhone have Am I
okay?, Left to spend, Next bill, Goal and Finances needs you widgets; iPhone has two Siri phrases and five Shortcuts
actions. A settings screen for the category choice and the refresh push are not built.

### Payday

When a paycheck arrives, nohmi asks one yes/no question per goal: "Hold $200 of this paycheck for
Emergency fund?" It works by hand and needs no agent.

| Rule | Behavior |
| --- | --- |
| Start | Only the posted deposit behind a schedule the person confirmed. A predicted or pending deposit, or two deposits that both fit, starts nothing. |
| Once | A question belongs to one paycheck and one goal. Reading it again, or replaying a sync, keeps the answer. |
| Amount | The goal's line in the month's approved budget, split across that month's paychecks by size. A goal the budget doesn't mention uses its target and deadline. A goal with neither, or one a recurring transfer already pays, is not asked about. |
| Limit | Goals share what Safe to spend has left after bills and the protected minimum, high priority first. A cut amount says what the plan was. Without Safe to spend there are no questions. |
| Yes | Records a hold that lowers Safe to spend until the next payday. No money moves, and the budget and the goal's progress stay as they are. |
| After | "I moved it" ends the hold because the balance already shows the move. Otherwise it ends on the next payday. Every answer can be undone. |
| Reversal | When the deposit is removed, matched as a transfer or refund, or its schedule goes back to review, its questions and holds stop counting at once. |
| Shortfall | A hold never makes Safe to spend negative, so it can't cause a heads up. |

While no current pay is confirmed, Finances Overview and Payday ask one question about the largest
regular deposit: "Is Harbor payroll your paycheck?" Yes confirms its schedule. No sets it aside and
asks about the next one. Interest is never suggested.

Today shows one row for the paycheck, without its amount, for three days and needs no agent. The
questions also sit in the Finances decision stack and the evening chart, ahead of category choices.

Payday sends no notification. Agents read the same view with `get_finance_payday` and record an
answer only when the person gives it.

## 5. Architecture and failure behavior

- `packages/domain`: validated shared contracts and money/lifecycle invariants.
- `packages/database`: tenant-owned records, revisions, durable claims, audit and migrations.
- Finance API modules: ledger meaning, setup, plans, policy, reconciliation, work and reviews.
- Shared Texting: consent, delivery, conversation claims, routing and response composition.
- Shared notification policy: eligibility once per work identity, then channel suppression.
- User Knowledge: typed reusable facts and purpose-bound retrieval; Finance owns operational notes.
- External host adapters: connection-bound delivery/continuation only; no copied finance playbooks.
- Typed API client, web and MCP: the same domain operations; no competing calculations or authority.

See the [contract and ownership plan](../implementation/plans/2026-09-13-finance-mvp.md). There is one
canonical Finance maintenance lifecycle. The foundation work traces callers and preserves the
stronger challenge/settlement guarantees while cutting callers over explicitly. Former product
protocol names require a hard cutover; do not introduce compatibility aliases. Data migration may
be phased, but new public naming must follow current repository instructions.

States distinguish execution progress from financial health. A run can finish with questions and
qualified totals; maintained requires verified scoped reconciliation. Blocked authority/evidence,
provider failure, ambiguous external delivery and user input each retain their own repair path.
Use revision guards, fenced leases, stable operation IDs and transactional outboxes where accepted
work outlives the request. Verify scope and tenant ownership before lookup or mutation, including
nested references and knowledge retrieval.

### Interactive transaction revisions

A signed-in transaction edit must supply `expectedTransactionUpdatedAt` and `expectedEditRevision`,
and both must match the locked row before notes, category or date change. A stale request returns
409 and preserves the later edit. Each accepted edit advances the revision even within the same
millisecond.

## 6. Release evidence

| Gate | Observable evidence |
| --- | --- |
| Fresh user | Connect a synced account, inspect coverage, correct a classification, review a proposed plan, approve its exact revision and verify that revision becomes active. Reject a stale approval after an edit. Repeat without an agent, then verify each optional host separately |
| Normal month | Receive income, pay bills, spend, contribute to savings/investments and review mutually consistent totals |
| Ambiguity | Shared expense plus partial reimbursement, prospective note, unmatched remainder, correction and later maintenance |
| Authority | Read-only rejection, inactive rule, stale approval, cumulative cap race, revoked credential and protected category |
| Recovery | Provider replay/removal, pending replacement, duplicate invocation/SMS, process interruption, stale source, offline host and uncertain send |
| Channel parity | App, API, MCP and SMS resolve one case; a manual correction wins without later reversal |
| Both hosts | Separate real Codex and Claude runs, terminated original session, later SMS reply, resumed domain result and overlapping invocation |
| Release | Fresh `pnpm verify`, reviewed migration transitions, production-equivalent connector/SMS/host evidence and operator recovery |

Use synthetic multi-tenant fixtures in the repository. Production smoke evidence records only
sanitized identifiers, timestamps, configuration capabilities and terminal states. Obtain explicit
authorization for actual SMS/provider connection tests; this plan is not consent to send messages.
No host, connector or SMS capability is marked shipped from mocks alone.

## 7. Decisions and gates still open

Cooper approved the specification and rollout on 2026-09-14, including monthly/USD scope, bounded
reallocation policy shape, context expiry controls and the SMS latency target. Implementation agents
cannot change these boundaries silently. Host feasibility and production evidence remain release
gates; approval alone does not satisfy them.

Host feasibility must choose and identify the actual supported Codex and Claude surfaces and their
continuation mechanisms. An SDK runner is not proof that a desktop app automation works; a Claude
Code routine is not proof of Cowork support. If either required host cannot pass, report a release
blocker and options to the user rather than dropping it from scope.

Venmo coverage is a separate go/no-go experiment. It must not delay the required Finance journey.
