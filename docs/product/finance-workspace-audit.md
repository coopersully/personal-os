# Finance workspace audit

December 11, 2026 · [Source at 409f1dad](https://github.com/coopersully/personal-os/tree/409f1dada2df9597acd64cba32b13f6e10e5c0e5) · [Finance contract](finance-workspace-plan.md) · [Current experience decisions](../design/pages/finances.md)

This document records the original findings. Follow the [reliability specification](../implementation/specs/2026-12-11-finance-reliability.md) and [implementation and regression map](../implementation/plans/2026-12-11-finance-reliability.md#implementation-and-regression-map) for the branch changes, later counterexamples and recovery procedure.

**[December 12 implementation and checks](#december-12-implementation-and-checks)** · The branch addresses the [16 follow-up findings](#december-12-follow-up) and expands the local catalog from 10 to 20 test users. The original 64 entries and the December 12 observations at `8987ce67` below are historical evidence. The branch checks record local behavior only.

## Where I would start

**64 findings across eight areas.** Start with these five. The first four were reproduced with synthetic database records. The widget issue comes from tracing the error path.

| Order | What can go wrong | First change |
| --- | --- | --- |
| 1 · [R2](#r2) | The review showed 100 changes and approval applied 101. | Require a complete, inspectable manifest before approval. |
| 2 · [A1](#a1) | A bank account returned as current with a missing purchase. | Keep a recovery record before advancing the shared cursor. |
| 3 · [L2](#l2) | An edit based on an older transaction still saved. | Check revisions under lock for every material edit. |
| 4 · [S3](#s3) | Confirming unchanged pay removed future income from Cash Flow. | Separate review history from schedule changes. |
| 5 · [X1](#x1) | A failed widget refresh can show cached amounts after visibility changes. | Recheck visibility on every return path before the next Mac release. |

| Area | Findings | First check |
| --- | --- | --- |
| [Accounts and balances](#accounts-connections-and-balances) | A1–A8 | Does current mean every linked account is caught up? |
| [Setup and Cash Flow](#setup-pay-bills-and-cash-flow) | S1–S10 | Are confirmed deposits and bills counted exactly once? |
| [Import and ledger](#import-ledger-and-corrections) | L1–L12 | Does a correction survive a second edit and the next sync? |
| [Reimbursements](#reimbursements) | E1–E4 | Can the same receipt lower spending twice? |
| [Spending and planning](#spending-budgets-and-planning) | B1–B13 | Can each amount be reconstructed from the right month and scope? |
| [Decisions and Activity](#decisions-notifications-and-activity) | R1–R6 | Does the exact decision lead to the exact effect? |
| [Automation and chat](#automation-chat-and-policy) | H1–H4 | Is an interrupted action safe to repeat? |
| [Mail, connections and other surfaces](#mail-connections-and-secondary-surfaces) | X1–X7 | Do privacy choices and evidence limits survive errors? |

[Original four findings](#recheck-of-the-original-four-findings) · [Shared code to consolidate](#shared-code-to-consolidate) · [Verification and limits](#verification-and-limits)

A person should be able to answer three questions with the same evidence on every screen. What money is mine? What is already spoken for? Did my correction stick? The biggest risks arise when a second route answers one of those questions with less information than the first.

1. **Protect private and durable records.** Close the widget visibility race, preserve bank changes across missing accounts, enforce edit revisions, and converge the ledger writers. A misleading number can be recalculated. Recovering a lost correction or missing bank event is harder.
2. **Make the payday answer defensible.** Honor account roles, ownership, freshness and currency. Confirm current jobs, keep confirmed schedules valid, and use actual remaining occurrences. Return the reason when a reliable amount is unavailable.
3. **Make the plan auditable.** Reconcile spending, carry, goal progress and allocations against one dated evidence set. Give each displayed amount a route back to the rows that explain it.
4. **Make decisions recoverable.** Preserve the exact question or approval through notification, retry, history and correction. Show whether the available evidence covers the whole request.

This is a review of the pinned source. Recommendations are proposals. The separate payroll and mobile changes in the original working tree are excluded from the baseline. No customer records were inspected. Examples below use synthetic amounts. There is no FX conversion assumption.

**Reading the findings.** P1 means a credible risk to privacy, stored records or a consequential money answer. P2 means a broken workflow, incorrect subset or material ambiguity. **Reproduced** identifies an exercised failure or intermediate output. **Traced** identifies a code path with a concrete trigger. **Gap** identifies incomplete coverage or a deliberate limitation worth reconsidering. Each item ends with a check a fix should pass. Source links point to the reviewed revision.

## Recheck of the original four findings

| Earlier concern | Result on clean main | Follow-up |
| --- | --- | --- |
| Mixed-currency setup | Reproduced. The verdict refuses to add currencies while the proposed monthly amounts still add them. | S1 |
| Unchanged pay breaks a confirmed schedule | Reproduced against PostgreSQL. Future occurrences disappeared after confirmation. | S3 |
| Stale cash and the apparent zero forecast | Reproduced stale and partly stale setup estimates. **Correction** — the zero fallback in [page L2537](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/page.tsx#L2537) is in a legacy panel bypassed by [workspace-page L73](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/workspace-page.tsx#L73). The live API still emits numbers from incomplete inputs. | S2, S5 |
| Approval link loses its target | Reproduced in the Expo browser alias. Routing to the queue is documented in the adapter. The queue can also omit the approval. | R1 |

## Accounts, connections and balances

<a name="a1"></a>

### A1 · P1 · Reproduced — a returning account can silently lose a charge

Two accounts share one bank cursor. Omit B from the account snapshot while its 8.25 charge arrives in the transaction page. The sync filters the charge out and commits the cursor. Restore B with an empty next page. Both cursors advanced and B was current with **zero matching rows**. The existing missing-account test checks the blocked state with an empty delta.

Persist a coverage gap or recoverable delta for a previously linked sibling before advancing the shared cursor. Keep unrelated accounts moving. Reconcile B against its last safe point before marking it current. **Check** additions, modifications, removals, a replay after a crash and an account that was never authorized. Each legitimate transaction appears once.

[finance-provider-item-sync-service L914](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-provider-item-sync-service.ts#L914) · [finance-provider-item-sync-service L1327](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-provider-item-sync-service.ts#L1327) · [finance-provider-item-sync-service L1067](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-provider-item-sync-service.ts#L1067) · [finance-provider-item-sync-service.integration.test L401](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-provider-item-sync-service.integration.test.ts#L401)

### A2 · P1 · Traced — a removed credit can stall the rest of a sync

A posted credit can back a reimbursement receipt. Provider removal attempts to delete the transaction. The receipt foreign key restricts deletion, so a page with unrelated changes can roll back and retry against the same dependency.

Preserve the original evidence and record its removal. Reopen or qualify the dependent receipt and reconcile any balance or occurrence evidence before committing the cursor. **Check** a matched credit removed alongside another account’s purchase, then replay the removal. Preserve history, correct the outstanding amount once and import the purchase.

[finance-reimbursement-service L895](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-reimbursement-service.ts#L895) · [finance-provider-item-sync-service L624](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-provider-item-sync-service.ts#L624) · [0168_schema_baseline L11534](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/database/migrations/0168_schema_baseline.sql#L11534)

### A3 · P1 · Traced — a confirmed reserve can become spending cash again

Setup sends the confirmed role to the classifier. Balances, Safe to spend, Position and Budget room construct smaller inputs and omit it. A bank-labeled checking account the person identifies as savings can reappear as spendable. Vault classification also depends on knowing whether a checking sibling exists outside the selected scope.

Require the effective role in one account adapter. Classify the full eligible sibling set before selecting included accounts. **Check** a checking-to-savings override, the inverse override and a vault with an excluded checking sibling across setup, Overview, Glance and Budget.

[setup-draft L352](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/setup-draft.ts#L352) · [spending-accounts L65](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/spending-accounts.ts#L65) · [account-balances L62](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/account-balances.ts#L62) · [finance-service L5574](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L5574) · [position L115](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/position.ts#L115) · [budget-room-service L129](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/budget-room-service.ts#L129)

### A4 · P1 · Traced — the sign of a card credit changes net worth

The balance projection preserves signed debts. The summary and position paths take the absolute value. With 1,000 cash and a −100 liability, one calculation gives 1,100 and the other 900. The older summary also substitutes zero for missing balances and a full share for unknown ownership. Some downstream screens withhold totals, so the wrong value is conditional on their qualification checks.

Use one signed, ownership-weighted calculation per metric with explicit availability and currency. **Check** card overpayment, overdraft, negative investment value, unknown share and a missing balance. Compare the account breakdown with the snapshot and Wealth.

[account-balances L120](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/account-balances.ts#L120) · [account-semantics L51](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/account-semantics.ts#L51) · [position L148](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/position.ts#L148) · [presentation-service L103](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/presentation-service.ts#L103) · [wealth-page L155](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/wealth-page.tsx#L155)

### A5 · P1 · Traced — different readers disagree on when a bank is stale

Status applies an age threshold. Account listing, duplicate selection and setup rely on stored states. A two-day-old account still marked current can appear eligible as the keeper. A healthy connection can also have a blocked sibling.

Calculate effective freshness per account from connection state, membership, account state and observation time. Recompute under lock before confirming a duplicate. **Check** crossing the 24-hour threshold after preview and a healthy connection missing one account. The affected account alone should need recovery.

[finance-status-service L143](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-status-service.ts#L143) · [account-service L76](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/account-service.ts#L76) · [account-duplicate-service L96](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/account-duplicate-service.ts#L96) · [setup-draft-service L98](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L98)

### A6 · P2 · Traced — intentional disconnect looks like an unfinished migration

Disconnect preserves history and clears the provider item reference. Status maps every unlinked Plaid account to an operator migration blocker, including retired duplicates excluded from planning. Global freshness can then suppress healthy wealth totals.

Separate intentional retirement, reconnectable failure and a genuine orphan. Retain inspection warnings on excluded accounts. Scope blockers to the calculation that needs the account. **Check** resolve a duplicate, preserve historical rows and verify the current keeper still supports the relevant metric. A genuine orphan must still surface.

[account-service L428](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/account-service.ts#L428) · [finance-status-service L119](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-status-service.ts#L119) · [finance-status-service L691](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-status-service.ts#L691) · [finance-status-service L973](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-status-service.ts#L973)

### A7 · P2 · Traced — deleting and disconnecting leave different connection records

Disconnect prunes stored account IDs. Direct deletion omits the equivalent membership cleanup. A surviving connection can list a deleted ID or remain connected after its final member goes away.

Share transactional membership cleanup across removal paths while keeping deletion and history retention distinct. **Check** remove one of two accounts, then the last. Reload the connections and verify status and members after each step and a retry.

[finance-service L9606](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L9606) · [account-service L458](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/account-service.ts#L458) · [account-service L205](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/account-service.ts#L205)

### A8 · P2 · Traced — synced names and settings do not reliably survive a round trip

The native editor saves a name that bank sync or relink overwrites. Native settings also discard account kind and offer invalid Cash or Investment choices that the API rejects.

Store a user alias separately from provider identity. Reuse the same eligibility rules in the picker and validation. **Check** rename, sync and relink, then list valid accounts for each setting. If kind changes, explain which saved choice needs attention.

[account-editor L198](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/account-editor.tsx#L198) · [account-service L608](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/account-service.ts#L608) · [finance-provider-item-sync-service L989](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-provider-item-sync-service.ts#L989) · [finance-settings L175](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/settings/finance-settings.tsx#L175) · [service L110](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/workspace-settings/service.ts#L110)

## Setup, pay, bills and Cash Flow

### S1 · P1 · Reproduced — mixed currency blocks the headline but still funds a plan

Two checking accounts in USD and EUR, two steady monthly deposits of 3,000 and 2,000 and two categorized expenses of 1,500 produce an unknown mixed-currency verdict, **500,000 cents of income and 300,000 cents of flexible spending**. The mobile arithmetic leaves 200,000 cents to allocate. The projection drops stream and expense currency, so a single known account currency cannot certify every input either. A null-only currency fixture still produced an estimate.

Carry currency and origin on every contribution. Require a known supported common currency for each aggregate. Return a typed unavailable plan and recheck the basis when creating the proposal. Let the person select a compatible account set. **Check** mixed, missing and unsupported codes, including a foreign transaction on a domestic account. No unsupported plan gets a buffer or approval action.

[setup-draft-service L103](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L103) · [setup-draft-service L324](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L324) · [setup-draft L556](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/setup-draft.ts#L556) · [setup-draft L605](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/setup-draft.ts#L605) · [setup-budget L45](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-budget.tsx#L45) · [setup-flow L702](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-flow.tsx#L702)

### S2 · P1 · Reproduced — one fresh account can vouch for stale cash

A stale checking balance of 6,000 produced a syncing state and an estimate of 6,000. Adding a current 6,000 account produced **ready and 12,000**. Setup tests whether *any* account is current. Glance checks every spending account and can withhold the answer. The forecast endpoint also treats a missing balance as zero. Setup and the simple forecast sum raw balances without applying the person's ownership share.

Build a shared eligibility result for the exact accounts contributing to each figure. Include freshness, signed share, connection state, missing evidence and excluded IDs. Preserve any usable breakdown separately. **Check** stale checking plus fresh savings, missing checking, half-owned cash, disconnected accounts, a legitimate zero and an actual shortfall. Glance, setup and API should agree on whether an amount can be stated.

[setup-draft L510](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/setup-draft.ts#L510) · [setup-draft L577](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/setup-draft.ts#L577) · [glance L194](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/glance.ts#L194) · [glance L259](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/glance.ts#L259) · [finance-service L5587](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L5587) · [finance-service L5638](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L5638)

<a name="s3"></a>

### S3 · P1 · Reproduced — confirming the same pay invalidates Cash Flow

A confirmed schedule had future income. Submitting the unchanged stream with its current revision and keep enabled advanced the source revision. The next occurrence read returned `source_changed` and no future income for that stream. Bill confirmation increments similarly. Inferred refresh can also advance the revision for changed observation metadata.

Separate the version of schedule-defining facts from review receipts and observations. Preserve the confirmation for equivalent terms. Require a successor for a real change in amount, timing, account or active state. Keep optimistic locking. **Check** repeat confirmation with a new request key, identical bank refresh, a new observation and a real cadence change. Historical matches survive and future rows appear once.

[setup-draft-service L610](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L610) · [setup-draft-service L652](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L652) · [finance-service L3983](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L3983) · [recurring-occurrence-service L210](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/recurring-occurrence-service.ts#L210)

### S4 · P1 · Reproduced and traced — yesterday’s payroll can fund tomorrow’s budget

The detector groups historical credits by normalized payer and infers confidence from timing and count. An average interval of 12–17 days becomes biweekly, which can turn 24 annual deposits into 26. January 1 and 15 followed by February 1 and 15 produced a regular biweekly classification. There is no current-job test. Setup retains review candidates, defaults them to yes, presents the draft first and sums steady sources even with expired dates. Two synthetic 3,000 monthly rows, one expired, yielded 6,000. Confidence and cadence are also conflated in the “irregular” label.

Ask which deposits are current, then ask once about the relationship when old and new deposits plausibly belong together. Timing, names and amounts can justify a question only. Persist the answer against the reviewed source identities and allow correction.

| Answer | Keep as history | Count going forward |
| --- | --- | --- |
| Same job, new payroll service | Former payer under the same job | Current deposit schedule once |
| Changed jobs | Separate former job with an end date | New job only, unless overlap is explicitly confirmed |
| Both jobs still active | Independent histories | Both schedules |
| One paycheck split across accounts | Linked components of one pay event | Each unique component once, one payday |
| Unsure, reimbursement or one-off | Original ledger entry and unresolved or excluded reason | No assumed recurring income |

Show stated gross and annualized take-home separately, rounded to the nearest 5,000 for display only. Leave unknown gross blank. Show last received, next confirmed date, cadence, confidence and which deposits explain the estimate. Support manual entry and withholding the payday answer during review. **Check** similar dates and amounts for both a switch and a job change, a final bonus, a second job, twice-monthly vs biweekly, partial deposits and a restart after confirmation. The separate payroll branch addresses parts of this design and needs its own verification.

[finance-cashflow L18](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-cashflow.ts#L18) · [finance-service L3934](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L3934) · [setup-draft L516](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/setup-draft.ts#L516) · [setup-draft L605](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/setup-draft.ts#L605) · [setup-flow L248](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-flow.tsx#L248) · [setup-flow L274](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-flow.tsx#L274) · [setup-flow L1025](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-flow.tsx#L1025)

### S5 · P1 · Traced — the payday forecast can miss repeated or partly settled bills

The simple forecast receives one next date per active source. Setup expands recurrences. Cash Flow has versioned occurrences and matches. A weekly 100 bill falling three times before payday reserves only 100 in the simple path. Already matched amounts can be reserved again. Setup uses the planning date while the simple forecast slices UTC and includes payday itself. A past stored payday can outrank a future stream.

Use the same owner-local occurrence range, remaining amounts and balance-reflection evidence. Define payday-day ordering explicitly. Retain the distinction between lowest projected balance and cash less bills and label the horizon. **Check** three weekly charges, one already paid and one half paid, month end, a debit on payday, a stale saved date and an evening near UTC midnight.

[finance-service L5553](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L5553) · [finance-service L5589](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L5589) · [finance-cashflow L72](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-cashflow.ts#L72) · [setup-draft L468](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/setup-draft.ts#L468) · [recurring-occurrence-service L231](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/recurring-occurrence-service.ts#L231) · [glance-service L117](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/glance-service.ts#L117)

### S6 · P1 · Traced — confirmation can freeze dates or preserve rejected income

Setup changes a kept source to user-owned. Refresh advances inferred sources only, so a later settled deposit need not advance a confirmed source’s next date. The profile writer can choose a past date. When the last steady source is rejected, previous recurring income and expected take-home can survive. The writer replaces planning obligations with only submitted kept bills.

Keep observed events, explicit overrides and versioned schedules separate. Derive the next occurrence from matches, retire only projections owned by the rejected source and preserve independent manual answers. **Check** two successive deposits, a skipped payday and a full removal after a previous confirmation. Verify profile, draft and forecast and protect unrelated manual obligations.

[setup-draft-service L616](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L616) · [setup-draft-service L715](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L715) · [setup-draft-service L731](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L731) · [finance-service L3968](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L3968) · [finance-service L4153](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L4153)

### S7 · P2 · Reproduced — a large candidate set cannot be submitted

The draft can return more than 50 pay or 200 bill candidates. The client submits every row, even rejected ones. A synthetic 51-row confirmation failed schema validation. Removing a selection does not shrink the request.

Use a revision-bound review session with bounded pages and one final confirmation, or return an explicit overflow state with a recovery path. **Check** 50/51 pay rows and 200/201 bills, a new row during review and resuming after interruption. Never silently trim the tail.

[setup-draft L195](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/setup-draft.ts#L195) · [setup-draft L516](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/setup-draft.ts#L516) · [setup-flow L271](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-flow.tsx#L271) · [setup-draft-service L74](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L74)

### S8 · P2 · Reproduced and traced — the first charge substitutes for history coverage

With history since January and the first supplied November expense on November 2, a December draft reported zero complete months. Moving that charge to November 1 yielded one. Conversely the newest 5,000 transactions can cut through a busy day with no truncation flag. Setup also consumes raw expenses rather than personal shares and active splits.

Use explicit account/date coverage, page deterministically and disclose partial evidence. Start from the Spending contribution set and layer bill matching on top. **Check** a quiet first day, a fully covered zero month, a missing interval, a split and a reimbursed purchase and a boundary with 5,001 rows.

[setup-draft-service L245](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L245) · [setup-draft-service L324](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L324) · [setup-draft L624](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/setup-draft.ts#L624) · [setup-draft L670](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/setup-draft.ts#L670) · [spending-contributions L182](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-contributions.ts#L182)

### S9 · P2 · Traced — a merchant is treated as a single bill

When adding a bill, the server can take the latest settled amount from another account with the same merchant while retaining the selected account ID. A second subscription to that merchant can be rejected as a duplicate. An unsettled selection sent to the API can inherit a different settled charge. The normal picker already filters pending rows.

Anchor the bill to the selected settled charge and propose related charges using account, currency, amount band and cadence. Allow a second independently confirmed series. **Check** a subscription costing 12 and a 100 annual renewal from one vendor on different cards, plus an unrelated newer purchase.

[setup-add-bill L46](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-add-bill.tsx#L46) · [setup-draft-service L395](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L395) · [setup-draft-service L415](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L415) · [setup-draft-service L451](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L451)

### S10 · P2 · Gap — mobile input visibility and ordering remain branch work

On main, the guided page has a scroll body and fixed footer with no local focus-to-keyboard coordination. Account traversal preserves input order, including within vault groups. These correspond to reported usability problems. The original working tree contains changes that were excluded from this audit.

Use shared keyboard insets and focus scrolling with the footer accounted for. Apply the same locale-aware name ordering to parents, children and pickers with stable tie-breaks. **Check** small iPhone, Android, large type, numeric keyboard, bottom sheets, focus changes and a new account arriving mid-review. Keep the current step stable.

[guided-setup-page L64](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/components/guided-setup-page.tsx#L64) · [account-kind L38](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/account-kind.ts#L38) · [setup-flow L138](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-flow.tsx#L138)

## Import, ledger and corrections

### L1 · P1 · Reproduced — an import can accept cancelled rows and collapse unrelated payments

The API parser returned a cancelled EUR 12.34 line as an expense with no currency. Two rows sharing a funding source got the same external ID. Without an ID the fallback includes the row index, so reordering a file changes identity. The writer ignores key conflicts. Mobile duplicates the parsing rules.

Use a shared provider-specific parser with validated dates, direction, settlement state, transaction ID and currency. Keep the server authoritative. Preview unsupported, ambiguous and duplicate rows and return counts after commit. Use an overlap check that preserves two genuine identical payments. **Check** reordered files, repeated funding source, cancelled and foreign rows, refunds and overlapping exports.

[finance-csv L80](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-csv.ts#L80) · [csv-import L96](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/csv-import.ts#L96) · [transaction-import L138](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/transaction-import.tsx#L138) · [finance-service L9334](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L9334) · [spending-contributions L159](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-contributions.ts#L159)

<a name="l2"></a>

### L2 · P1 · Reproduced — a stale transaction edit can succeed

A breakdown written against the original timestamp succeeded. A note sent with the old timestamp then also succeeded. The lock checks that timestamp only for a reviewed execution or date change. A stale category edit can additionally replace newer allocations. The compatibility web editor drops the timestamp on ordinary save.

Compare the supplied revision under the lock for every edit and require it for destructive changes. Keep the unsaved text and offer reload on conflict. **Check** submit two edits from the same version in opposite orders, including a new split and a stale category. One wins and the other cannot erase it.

[finances L244](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/routes/finances.ts#L244) · [finance-service L10601](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L10601) · [finance-service L10670](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L10670) · [transaction-notes L47](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/transaction-notes.tsx#L47) · [page L556](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/page.tsx#L556)

### L3 · P1 · Traced — two split implementations disagree about settlement

One route preserves the original and writes allocations. Another converts the parent to a transfer and inserts children without inheriting pending state or currency. Exact-cent validation and a version check exist, but a pending purchase can appear as posted children.

Converge on the versioned allocation service. Keep the provider transaction intact, block durable splits until posted and migrate legacy relationships without duplicating value. **Check** a pending 100 split 60/40, replacement by the posted charge, a provider amount change and a replay. Posted-only totals must never lead settlement.

[finances L929](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/routes/finances.ts#L929) · [ledger-service L519](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/ledger-service.ts#L519) · [ledger-service L551](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/ledger-service.ts#L551) · [schema L3179](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/database/src/schema.ts#L3179) · [finance-service L9978](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L9978)

### L4 · P1 · Traced — classification can update the label while spending keeps the old category

The ledger classification route writes a parent and decision. The inbox has another direct writer. Spending prefers active allocation categories. An allocated Dining transaction reclassified as Groceries can therefore read differently in the transaction row and chart.

Use a single classification command that understands allocations, existing claims, pending records, review closure and revision checks. Distinguish relabeling an allocation from replacing a split. **Check** apply the same correction via details, batch and inbox. Spending, budget, ledger and history should agree.

[ledger-service L370](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/ledger-service.ts#L370) · [inbox-service L695](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/inbox-service.ts#L695) · [spending-contributions L182](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-contributions.ts#L182) · [finance-service L10615](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L10615)

### L5 · P1 · Traced with schema probe — a resolved inbox link can disappear from totals

The inbox relationship writer supplies actor and request identifiers only. That object failed the domain provenance schema in a direct probe. Spending, Position and Balance basis skip records with invalid provenance. The review can still close. Direct ledger linking builds fuller evidence and checks distinct IDs.

Share a transactional relationship writer. Audit previously affected rows, reconstruct only verifiable evidence and surface the rest for repair. **Check** link the same valid pair from each surface, reject a self-link and confirm identical recognition and audit results.

[inbox-service L742](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/inbox-service.ts#L742) · [inbox-service L784](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/inbox-service.ts#L784) · [common L18](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/common.ts#L18) · [spending-service L412](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-service.ts#L412) · [position-service L242](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/position-service.ts#L242) · [balance-basis-service L209](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/balance-basis-service.ts#L209) · [ledger-service L438](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/ledger-service.ts#L438)

### L6 · P1 · Traced — unequal transfer legs can hide spending

The link writer checks distinct owned records. Recognition considers positive inflow and outflow sufficient for completeness when other supported-source checks pass. A 100 debit paired with a 1 credit can remove the entire debit from spending.

Validate currency, settlement, account identity and the balanced source amounts. Represent fees, partials and ownership adjustments explicitly. Leave mismatches unresolved. **Check** 100/1, 100/99 plus a documented fee, same-account records, pending legs and a valid jointly owned transfer.

[ledger-service L438](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/ledger-service.ts#L438) · [recognition L136](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/recognition.ts#L136) · [recognition L165](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/recognition.ts#L165) · [recognition L329](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/recognition.ts#L329)

### L7 · P1 · Traced — a card payment can be paired to the wrong receipt

The matcher pairs funding and observed card rows by amount and date proximity before currency qualification. A 100 USD payment can be removed because of an unrelated 100 EUR receipt. Position also reads a smaller transaction shape than the spending settlement path.

Require matching currency, applicable account scope and sufficient payment evidence. Use the same settlement identity in setup, Spending and Position. **Check** two cards with equal payments, a foreign receipt, an unlinked card, and a purchase followed by settlement. Count the purchase once.

[card-payment L71](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/card-payment.ts#L71) · [spending-contributions L96](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-contributions.ts#L96) · [spending-contributions L159](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-contributions.ts#L159) · [position-service L286](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/position-service.ts#L286)

### L8 · P1 · Traced — a personal payee rule is global

A fixed name pattern is evaluated ahead of learned categories for every owner. Ordinary reconciliation can reclassify a matching credit without an explicit decision as a rent expense at full confidence. The name is intentionally omitted here.

Remove personal exceptions from global detection. Preserve explicit decisions, scope any repeat rule to the owner and never derive direction from a name. Identify affected records for review before correction. **Check** two owners with the same text, a reverse payment, an existing learned category and an explicit correction.

[finance-service L527](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L527) · [finance-service L2131](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L2131) · [finance-service L2283](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L2283) · [finance-service L4400](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L4400)

### L9 · P2 · Reproduced — category search and export miss split transactions

A 62.14 purchase with a 20 Health allocation appeared in the breakdown but was absent from a Health category query. Filtering by budget ID uses contributing transactions, while filtering by category uses the parent alone. Mobile filtered export inherits the omission.

Match active allocations before pagination, falling back to the parent where appropriate. Return the transaction once and label full amount and matching share. **Check** two allocations in the same category, superseded shares, the budget link, category filter and CSV.

[finance-service L2846](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L2846) · [finance-service L2854](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L2854) · [finance-service L10135](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L10135) · [transaction-csv L27](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/transaction-csv.ts#L27)

### L10 · P2 · Reproduced and traced — merchant identity can collapse or change between screens

Two different Japanese merchant names both normalized to the empty string. The alias lookup can reuse that key within an owner. Separately, display-name edits change list rendering while search, sorting and the older detail serializer still use bank text.

Preserve Unicode letters and numbers, decline empty or ambiguous auto-matches, and review existing collisions before rekeying. Expose raw and display names consistently. **Check** distinct non-Latin names, a renamed Z-to-A merchant, search by either name, stable cursor ordering and detail navigation.

[merchant-identity L8](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/merchant-identity.ts#L8) · [merchant-service L51](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/merchant-service.ts#L51) · [finance-service L2717](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L2717) · [finance-service L2855](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L2855) · [ledger-service L56](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/ledger-service.ts#L56)

### L11 · P2 · Gap — a single correction can change the future merchant rule

Legacy paths upsert a learned rule and can remove it when clearing a category. Existing tests encode parts of this behavior. The intended rule experience calls for a preview of scope and consequences.

Separate “this purchase” from changing a rule. Show the old rule, affected matches, conflicts and how to undo it. **Check** clearing a one-off correction preserves a separately confirmed rule and a stale preview cannot replace a newer rule.

[finance-service L3610](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L3610) · [finance-service L6530](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L6530) · [finance-service L10725](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L10725) · [finance-service.integration.test L3512](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.integration.test.ts#L3512) · [finance-workspace-plan L250](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/docs/product/finance-workspace-plan.md#L250)

### L12 · P2 · Traced — manual entry can land in a bank account with fewer correction options

The compatibility transaction form can submit an expense against a synced account using UTC today. The API accepts an owned target, while date correction and manual deletion are restricted. Native entry already filters to manual accounts.

Enforce a consistent manual-entry target and owner-local date, or explicitly support editable manual overlays with distinct origin. **Check** attempts from both clients and direct API, a late-evening date and existing manually created entries on linked accounts.

[page L450](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/page.tsx#L450) · [finance-service L9206](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L9206) · [finance-service L10519](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L10519) · [ledger-service L329](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/ledger-service.ts#L329) · [transaction-new L49](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/transaction-new.tsx#L49)

## Reimbursements

### E1 · P1 · Traced — a foreign credit can settle a domestic claim

Suggestions and the locked match operation check numeric amounts and posted income without requiring a known common currency across the source expense and credit. A USD 50 case can be marked received using EUR 50. Withholding personal cost later cannot repair the receipt.

Validate active allocation, source ownership and effective currency on both read and locked write. **Check** missing and conflicting currency, a stale source and a valid same-currency partial. Failed matches leave received and outstanding values unchanged.

[finance-reimbursement-service L342](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-reimbursement-service.ts#L342) · [finance-reimbursement-service L855](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-reimbursement-service.ts#L855) · [finance-reimbursement-cost L182](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-reimbursement-cost.ts#L182)

### E2 · P2 · Traced — cancelling a case may still block the correction it recommends

The allocation replacement guard finds historical cases, including a cancelled case with no receipts. Cancelling keeps the reference. Retrying a split can return the same conflict.

Allow superseding an allocation after cancellation with zero receipts while preserving its history. Require explicit unmatching or reassignment when receipts exist. **Check** cancel, re-split and inspect the old case. Repeat with a partial receipt and verify the stronger guard.

[finance-service L3660](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L3660) · [finance-service L10009](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L10009) · [finance-reimbursement-service L798](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-reimbursement-service.ts#L798)

### E3 · P1 · Traced — a later refund-like reimbursement can reduce spending twice

A January reimbursable share is already excluded from personal cost. In a February-only read, the expense allocation may be outside the match lookup, leaving its February credit eligible as a refund. Active allocations on the credit can also replace the adjusted gross value.

Load receipt links by both expense and credit identity across the boundary. Remove matched cents once before distributing the remainder. **Check** full and partial credits in the following month with and without credit allocations. January plus February must reconcile to the combined range.

[finance-service L596](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L596) · [finance-service L1065](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L1065) · [finance-service L9659](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L9659) · [finance-allocation-projections L77](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-allocation-projections.ts#L77)

### E4 · P2 · Traced — a reimbursement can be overdue a day early

The status calculation slices the UTC date. For an owner west of UTC an item still due today may already look late. Use the planning-timezone date shared with the relevant period. **Check** before and after local midnight, a daylight-saving boundary and a fully paid item.

[finance-reimbursement-service L52](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-reimbursement-service.ts#L52) · [setup-draft-service L58](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L58)

## Spending, budgets and planning

### B1 · P1 · Traced — budget status can disagree with personal spending

Legacy category status and pace aggregate owner transactions without consistently applying planning inclusion, ownership share and supported currency as Spending does. Setup builds a third category basis. A half-owned 100 expense, an excluded 80 expense and a foreign 20 expense can therefore produce very different answers for the same category.

Compute eligible contributions once. Apply each view’s declared pending, refund and period policy separately. **Check** the example should contribute 50 on the personal basis, show the unsupported source separately and drill down to the correct share.

[finance-service L2737](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L2737) · [finance-service L9632](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L9632) · [spending-contributions L151](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-contributions.ts#L151) · [setup-draft-service L324](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/setup-draft-service.ts#L324)

### B2 · P1 · Traced — an unverified prior month can create room this month

The rollover reader records coverage and freshness, then closes months from observed contributions, defaulting absent spending to an empty map. A successful but incomplete read can therefore look like an unspent allowance. Native category views and Budget room consume the resulting positive carry. Exception handling covers failed reads separately.

Qualify carry by month and affected scope. Show confirmed and provisional amounts separately and withhold unsupported usable room. **Check** a 500 line under unknown coverage versus a certified month with zero purchases, a late charge and a missing middle month. Explain any recalculation.

[budget-rollover-service L199](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/budget-rollover-service.ts#L199) · [budget-rollover-service L264](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/budget-rollover-service.ts#L264) · [budget-room-service L170](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/budget-room-service.ts#L170) · [budget-carry L21](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/budget-carry.ts#L21) · [budget-category L53](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/budget-category.tsx#L53)

### B3 · P2 · Gap — carry depends on labels and on which client reads it

Native category room adds a separate rollover read by lowercase name. Budget room uses category IDs. The legacy limits API excludes carry, a [documented limitation](finance-workspace-plan.md#monthly-rollover). Bill linkage also strips a suffix from the allocation key and takes the first matching open name. Renaming or duplicate names can detach or misassign payments, including when old months are recomputed.

Persist bill and line identity alongside category ID. Return limit, carry, spending, remaining, period and evidence together for every client. Keep recalculation visible. **Check** two same-name renewals, a rename, missing bill, reversed payment, disabled carry and a historical month. Carry must be added once.

[budget-rollover-service L50](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/budget-rollover-service.ts#L50) · [budget-rollover-service L241](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/budget-rollover-service.ts#L241) · [budget-room L234](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/budget-room.ts#L234) · [budget-carry L34](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/budget-carry.ts#L34) · [setup-budget L225](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-budget.tsx#L225)

### B4 · P1 · Traced — gross income can become planning capacity

Reliable monthly income falls back to gross annual income divided by twelve when adequate observed income and expected net pay are missing. Wealth independently prefers gross over observed deposits and subtracts category limits. Its trailing query has a lower date bound but lacks equivalent posted, inclusion, upper-date and currency safeguards. Gross salary is useful context but cannot establish cash available to allocate.

Keep gross, net deposits, expected net and their evidence windows distinct. Withhold take-home capacity when no qualified net basis exists. **Check** 120,000 gross, 7,000 monthly net and 8,000 in allocations. Never infer 2,000 available from gross. Add pending, future and excluded income rows.

[finance-planning L57](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-planning.ts#L57) · [finance-status-service L626](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-status-service.ts#L626) · [finance-status-service L1058](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-status-service.ts#L1058) · [finance-service L9853](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L9853) · [finance-service L9881](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L9881)

### B5 · P1 · Traced — snapshot combines the newest proposal with active-plan language

The default version read chooses the newest record regardless of status or effective month. Snapshot can lose the active ID while displaying a newer proposal’s allocated amount. It labels plan capacity as remaining even though capacity is income less recurring commitments.

Select the applicable approved version for the requested month and expose drafts separately. Define unallocated resources, remaining category room and cash through payday independently. **Check** an active plan, a newer proposal, a future approval and 500 spent. Only the appropriate figures should change.

[profile-budget-service L408](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/profile-budget-service.ts#L408) · [presentation-service L97](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/presentation-service.ts#L97) · [finance-status-service L1175](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-status-service.ts#L1175) · [finance-planning L68](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-planning.ts#L68)

### B6 · P2 · Traced — a setup budget loses the pay source required for payday room

Setup sends one aggregate Pay resource with no source ID. The API preserves that shape. Budget room requires a unique attached income identity and the payday model requires a selection. Even a person with one confirmed job can reach the next screen without the identity needed to qualify the result.

Attach a verified source to each resource and an explicit horizon choice for multiple incomes. Preserve separate split components without double counting. **Check** approve a setup plan for one job with all other evidence present, then repeat for two jobs and a payroll switch. Never select an arbitrary stream.

[setup-flow L717](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-flow.tsx#L717) · [profile-budget-service L304](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/profile-budget-service.ts#L304) · [budget-room-service L194](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/budget-room-service.ts#L194) · [payday-projection L220](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/payday-projection.ts#L220)

### B7 · P2 · Traced — the monthly budget ring needs evidence for future dates

Monthly qualification spans the whole month. Daily bins correctly mark future dates unknown. The aggregate is complete only if every day is complete, and native Budget hides the ring otherwise. Even perfect coverage through today cannot satisfy that condition mid-month. Ordinary sync also cannot certify historical zeroes by itself.

Keep the full-month target and calculate observed coverage only through the owner-local cutoff. Show provisional spending and missing periods separately. Establish an evidence-backed interval writer before promising certified historical coverage. **Check** complete evidence through December 11, one missing day, a fully covered zero day and the first day of the next month.

[spending-budget L51](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-budget.ts#L51) · [spending-contributions L299](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-contributions.ts#L299) · [spending-contributions L326](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-contributions.ts#L326) · [budget-overview L118](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/budget-overview.tsx#L118) · [finance-spending L83](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/docs/engineering/finance-spending.md#L83)

### B8 · P2 · Traced — the same tap changes the spending question

Native Spending uses all accounts and automatic grouping even when the person saved a subset or grouping. The Overview link carries period and mode only. The destination reapplies preferences for pending, basis, refunds and uncategorized rows. A pending 40 included in the card can disappear on tap. Compatibility web reads the saved account selection.

Define a typed navigation scope for the originating metric, with temporary overrides that never change defaults. **Check** all, empty and one-account selections, posted-only preferences, grouped and uncategorized transactions. Opening the card should reconcile exactly. Opening Spending independently should honor the saved preferences.

[overview L113](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/overview.tsx#L113) · [spending L430](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/spending.tsx#L430) · [spending L446](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/spending.tsx#L446) · [spending-data L27](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/spending-data.ts#L27) · [spending-page L149](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/spending-page.tsx#L149) · [finances L665](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/docs/design/pages/finances.md#L665)

### B9 · P2 · Traced — unrelated history can qualify the wrong period and invalidate paging

The dashboard reads owner history and checks unsupported currency beyond the displayed range. Recognition qualifications can downgrade every otherwise complete bin. Drilldowns rebuild the dashboard and issue separate detail reads per selected ID. An old unrelated edit can change a broad revision while someone pages through a recent week.

Keep out-of-period dependencies such as refunds and transfer legs, but scope qualifications and revisions to affected records and days. Batch details under one consistent read. **Check** an unrelated foreign purchase two years ago versus an old expense linked to this week’s refund. Measure query count for 1 and 50 details and verify stable pages across unrelated edits.

[spending-service L174](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-service.ts#L174) · [spending-service L214](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-service.ts#L214) · [spending-service L303](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-service.ts#L303) · [spending-contributions L127](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-contributions.ts#L127) · [spending-qualification-scope L6](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/spending-qualification-scope.ts#L6) · [finance-spending L84](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/routes/finance-spending.ts#L84)

### B10 · P2 · Traced — setup allocates goals using weaker evidence than Goals

Goals checks owner, version, date and a matching progress statement. Setup subtracts the raw current amount from the target. A failed goals read can become an empty list and move money into the buffer. The mobile progress helper also duplicates domain checks because its runtime lacks one currency API.

Expose applicable progress and its reason from the server. Show unknown progress or an unavailable goal read before approval, with an explicit option to proceed without funding. **Check** stale goal version, changed currency, future evidence, a failed read and a known zero. Confirm the final plan explains any unfunded goal.

[setup-budget L80](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-budget.tsx#L80) · [setup-flow L155](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-flow.tsx#L155) · [setup-flow L585](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-flow.tsx#L585) · [goal-progress L16](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/goal-progress.ts#L16) · [goal-scenario-projection L99](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/goal-scenario-projection.ts#L99)

### B11 · P2 · Reproduced — the scenario simulator keeps charging a paid-off debt

With 1,000 starting cash, a 100 balance, a 100 monthly payment, no other flows and six months, the result says payoff in one month and a low point of 400. The fixed-expense assumption is disclosed, but the two outputs describe different outcomes. Runway also uses only housing and debt, regardless of other essential allocations.

Model a capped final payment and stop subsequent payments, or explicitly show where freed cash goes. Label the runway denominator and assumptions. Use integer minor units through the projection. **Check** the fixture bottoms at 900 with no reallocation. Add a partial final payment, zero payment, missing balance and an essential non-housing cost.

[finance-scenario-service L49](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-scenario-service.ts#L49) · [finance-scenario-service L58](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-scenario-service.ts#L58) · [finance-scenario-service L136](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-scenario-service.ts#L136) · [scenarios L213](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/scenarios.tsx#L213)

### B12 · P1 · Traced — a period review can compare different time windows

The period label comes from the position checkpoint. An all-outstanding projection loads transactions without period bounds. A window review can use present cash, monthly income and current net flow to infer its opening and closing balances. The report subtracts projection spending from that income.

Build every reported figure from the same owner, period, evidence cutoff and ledger snapshot. Leave opening or closing balances unknown without suitable evidence. **Check** 900 in a prior month and 100 in the reviewed month. Reopen a historical review after a new deposit and verify its original figures.

[finance-service L1123](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L1123) · [finance-service L1533](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L1533) · [finance-period-review-service L71](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-period-review-service.ts#L71) · [finance-period-review-service L270](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-period-review-service.ts#L270) · [finance-period-review-service L345](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-period-review-service.ts#L345)

### B13 · P1 · Traced — an unresolved review can describe proposed totals as current

When questions remain, the review revalidates a candidate projection that overlays prepared actions. The copy says totals reflect the current ledger. A proposed reimbursement can already change the displayed personal cost.

Keep challenge validation on the proposed version, show posted totals separately and identify the proposed delta. **Check** a 100 expense with a prepared 20 reimbursement and an unresolved question. Current remains 100 until the change is applied. Rejection leaves it unchanged.

[finance-period-review-service L252](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-period-review-service.ts#L252) · [finance-period-review-service L312](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-period-review-service.ts#L312) · [finance-service L1301](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L1301) · [finance-service L1383](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L1383) · [finance-service L1718](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L1718)

## Decisions, notifications and Activity

### R1 · P2 · Reproduced and traced — an approval link can lead to an empty queue

The Expo browser alias maps a valid `finance-action` ID to `/finances/assistant?view=For+you`, losing the ID. The API limits recent non-question reviews before clients filter pending ones. An older approval can disappear behind 200 newer terminal records on native or 50 on compatibility web. The API already supports an exact ID.

Resolve the owner-scoped record first. Show its present state, including expired, superseded and already decided. Separately filter pending work before cursor pagination. **Check** two pending records, 201 later completions and a notification opened after another device resolves the target.

[web-route L80](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/web-route.ts#L80) · [work-item-projection L143](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/work-item-projection.ts#L143) · [finance-action-service L3789](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-action-service.ts#L3789) · [review-approvals L24](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/review-approvals.tsx#L24) · [review-queue L46](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/review-queue.tsx#L46)

<a name="r2"></a>

### R2 · P1 · Reproduced — approval can cover more changes than a person can inspect

A passing integration fixture deliberately stores 101 candidate items and 100 public changes. In a separate disposable database run I approved the candidate as its synthetic owner. The review returned **100 changes** and **101 transactions received categories**. The private approval fingerprints cover the full set. The UI’s expand action can reveal only those 100. Settlement revalidates the full prepared list. The list limit protects response size but does not establish informed approval of the hidden tail.

Return total counts and a paged, redacted manifest bound to the exact candidate revision. Block approval if the full scope cannot be inspected, or split into independently reviewable batches before proposing. **Check** 101 distinct changes, two items with 60 summaries each, a material last change and a stale final page. No unpreviewable change should ride along.

[finance-action-service.integration.test L916](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-action-service.integration.test.ts#L916) · [finance-action-service L3138](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-action-service.ts#L3138) · [finance-action-service L3190](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-action-service.ts#L3190) · [finance-action-service L3255](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-action-service.ts#L3255) · [review-approvals L148](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/review-approvals.tsx#L148)

### R3 · P1 · Traced — a stale review answer can overwrite a newer correction

Case and transaction revisions are optional. Native decision submission includes them. Compatibility web and tool paths can omit them. A still-open review can write a category after the person has edited the underlying transaction elsewhere.

Require the presented revisions for consequential resolutions. Verify both together under the lock. **Check** leave the case open, edit the transaction on another device and submit the original answer. Preserve the latest correction and ask for a new review.

[inbox L106](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/inbox.ts#L106) · [inbox-service L585](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/inbox-service.ts#L585) · [inbox-service L695](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/inbox-service.ts#L695) · [review-page L566](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/review-page.tsx#L566) · [finances L945](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mcp/src/tools/finances.ts#L945) · [finance-decision L78](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/api-client/src/features/finance-decision.ts#L78)

### R4 · P2 · Traced — a question is delivered as an approval

The work projection distinguishes action questions from approvals. Push and the SMS notification query treat all pending action rows as approvals. Both URL forms collapse to the same action type, and the destination approval list explicitly excludes questions. The SMS execution guard still limits which actions can be answered.

Carry typed work identity through notifications and canonical links, or resolve kind from the owned ID. Offer an answer form for questions and retain the narrower SMS reply policy. **Check** simultaneous question and approval, deferred work, an expired link and an unsupported SMS reply.

[work-item-projection L141](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/work-item-projection.ts#L141) · [native-push-runtime L27](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/native-push-runtime.ts#L27) · [native-push-service L256](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/native-push-service.ts#L256) · [finance-notification-runtime L70](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-notification-runtime.ts#L70) · [sms-approval-service L38](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/sms-approval-service.ts#L38) · [url L139](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/client-features/src/navigation/url.ts#L139)

### R5 · P2 · Traced — ordinary answers can return successfully and leave the question open

The compatibility queue accepts plain text. The API client sends strings unchanged. The server expects a JSON object with typed fields and returns `needs_input` for a plain answer. The web handler refreshes on transport success without using that status. Stale approvals can also require more input.

Render the expected fields with typed controls. Interpret the domain outcome and retain the draft on retries. **Check** a number, account selection, invalid field and changed approval. Only a confirmed resolution should clear the form.

[review-queue L61](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/review-queue.tsx#L61) · [review-queue L159](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/review-queue.tsx#L159) · [finances L1264](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/api-client/src/features/finances.ts#L1264) · [finance-action-service L4089](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-action-service.ts#L4089) · [finance-action-service L4173](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-action-service.ts#L4173)

### R6 · P2 · Traced — incomplete Activity can look empty

Native Activity renders “No recorded activity yet” when returned entries are empty, even if the API reports omitted evidence or more pages. It lacks the compatibility renderer’s option for delivery evidence.

Show the coverage qualifier, a path to more entries and a deliberate delivery-history option. Keep proposed, applied and delivered events distinct. **Check** a fully filtered first page with a cursor, a notification-only interval, unsupported evidence and a truly empty history.

[assistant L17](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/assistant.tsx#L17) · [assistant L59](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/assistant.tsx#L59) · [activity-service L205](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/activity-service.ts#L205) · [activity-service L372](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/activity-service.ts#L372) · [activity-page L235](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/activity-page.tsx#L235)

## Automation, chat and policy

### H1 · P2 · Traced — a delayed response can create two registrations

Native recovery looks for a new schedule with the same label, connection, host and trigger. After another list miss the form reopens. The first request can still commit late. Each creation generates a new identity. This concerns registrations, with external execution still dependent on the host.

Use a durable owner-scoped request key bound to the schedule payload. Query the exact receipt and retain it through reconnects. **Check** delay the first commit through both reads and retry. One intent creates one registration while two intentionally identical requests remain possible.

[automation-registration L314](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/automation-registration.tsx#L314) · [automation-registration L344](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/automation-registration.tsx#L344) · [automation-host-service L975](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/automation-host-service.ts#L975)

### H2 · P1 · Traced — two tabs can redirect the same pending answer

The recovery request names a replacement schedule without the version or previous binding the user saw. A row lock serializes requests, but an answer can remain pending after the first reassignment. A stale second selection can redirect it to a different authorized host for the same owner.

Compare the expected binding under lock, keep identical retries idempotent and show the receiving host. **Check** two different replacements racing before dispatch. Only one succeeds and the losing host cannot read that answer.

[host-settings L256](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/host-settings.tsx#L256) · [automation-hosts L97](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/routes/automation-hosts.ts#L97) · [automation-host-service L689](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/automation-host-service.ts#L689) · [automation-host-service L751](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/automation-host-service.ts#L751)

### H3 · P2 · Traced — switching Assistant views can lose the retry identity

The native composer keeps draft and message key on the mounted component. A tab switch can discard both after the server commits but before the receipt returns. Re-entering and sending generates a new key, so server deduplication cannot recognize the retry.

Retain a session- and owner-scoped pending message until authoritative history resolves it. Clear on sign-out. **Check** lost receipt, view switch, retry, a deliberate repeated message and an owner change.

[conversation-composer L24](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/conversation-composer.tsx#L24) · [assistant L137](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/assistant.tsx#L137) · [conversation-persistence L873](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/conversation-persistence.ts#L873) · [conversation-page L53](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/conversation-page.tsx#L53)

### H4 · P2 · Gap — host instructions disagree with the current approval policy

Older plan wording and issued instructions always require a person for a budget. The later [approval policy](../design/pages/finances.md#accepted-direction-approvals-and-finance-activity) permits persisted review bypass with the required scopes, source checks and agent attribution. Treat this as contradictory guidance. There is no finding here of unauthorized execution.

Generate versioned host guidance from the effective policy and reconcile superseded documentation. **Check** bypass off, bypass on with sufficient scopes, missing scope, revoked policy and changed evidence. Report who actually approved each change.

[finance-workspace-plan L219](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/docs/product/finance-workspace-plan.md#L219) · [automation-prompts L18](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/automation-prompts.ts#L18) · [budget-authority L23](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/budget-authority.ts#L23) · [finances L396](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/docs/design/pages/finances.md#L396)

## Mail, connections and secondary surfaces

<a name="x1"></a>

### X1 · P1 · Traced — the Mac widget can reuse private amounts after visibility is disabled

The widget checks visibility before a request and again on success. Its general error fallback checks only server and account identity before returning previously captured cache data. Visibility can change without changing that identity. This is a specific race in source, with no observed production disclosure.

Run the same current identity and visibility gate before every cache return, invalidate cached results on disable and reload the widget timeline. **Check** begin a refresh with an old cache, turn Finance off for the same account and fail the network request. Verify the disabled state contains no amounts. Repeat on sign-out and account switch.

[FinanceWidgets L39](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/desktop/macos/Widgets/FinanceWidgets.swift#L39) · [FinanceWidgets L65](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/desktop/macos/Widgets/FinanceWidgets.swift#L65) · [Models L135](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/desktop/macos/Sources/PersonalOsNative/Models.swift#L135)

### X2 · P2 · Traced — a bill can inherit the wrong currency in a ritual or widget

A next bill can still be selected when a mixed-currency verdict withholds spending. Rituals format it with the overall Glance currency. The ritual and Mac formatting paths default missing currency to USD.

Carry the supported currency on each amount or withhold that value. **Check** mixed accounts with a EUR bill, a missing code, a USD bill and an actual shortfall across Glance, ritual and widget.

[glance L264](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/glance.ts#L264) · [glance L347](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/glance.ts#L347) · [ritual-sources L37](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/ritual-sources.ts#L37) · [ritual-sources L95](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/ritual-sources.ts#L95) · [FinanceGlance L157](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/desktop/macos/Sources/PersonalOsNative/FinanceGlance.swift#L157)

### X3 · P1 · Traced — Mail setup overstates both coverage and data minimization

A failed mailbox can coexist with a successful one. The scan limits mailboxes, and prior dismissals are filtered from suggestions. Zero remaining suggestions still produces “Every bank and card in your Mail from the last year is linked.” The scan copy says only bank, kind and last four digits are retained. Stored evidence also includes the sender, mailbox, thread reference and date.

Show “No more accounts found in the mail we checked” and list incomplete sources with retry. Align the disclosure and retention with the evidence actually required. **Check** one failed mailbox, more than 20 mailboxes, previously dismissed results, permission revocation and inspection of retained fields.

[setup-mail-accounts L115](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-mail-accounts.tsx#L115) · [setup-mail-accounts L284](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-mail-accounts.tsx#L284) · [setup-mail-accounts L295](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/setup-mail-accounts.tsx#L295) · [mail-accounts-service L231](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/mail-accounts-service.ts#L231) · [mail-accounts-service L343](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/mail-accounts-service.ts#L343) · [mail-accounts-service L404](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/mail-accounts-service.ts#L404)

### X4 · P2 · Traced — newer Mail evidence can change the question without changing its revision

The find key uses institution and last four digits, with a shared fallback for missing digits. A newer message can overwrite kind and source details without advancing the answer revision. A still-open card can then answer changed evidence.

Distinguish ambiguous finds and invalidate the reviewed revision when material identity changes. Preserve decisions for verified equivalent evidence. **Check** two products with the same suffix, two with no suffix and a different kind arriving while the original question is open.

[mail-accounts-service L73](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/mail-accounts-service.ts#L73) · [mail-accounts-service L355](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/mail-accounts-service.ts#L355) · [mail-accounts-service L717](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/mail-accounts-service.ts#L717)

### X5 · P2 · Traced — receipt review’s advertised permission and matching behavior diverge

Receipt review is cataloged as a Finance read. Its POST route falls through the generic write policy. The Mail search checks enabled mailboxes and returns bounded references, but its bare amount regular expression treats the decimal point as a wildcard. A merchant plus “12x34” can support a 12.34 candidate. A single hit receives 0.92 confidence, and a transient search failure can look like disabled Mail.

Reconcile the route and capability, enforce the intended Mail evidence permission explicitly and parse exact currency-qualified values. Distinguish unavailable, disabled, no result and conflicting evidence. **Check** read-only and revoked access, 12x34, 1234, multiple matches, a timeout and a genuine receipt. Keep the evidence redacted and require review.

[capabilities L362](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/domain/src/finance/capabilities.ts#L362) · [finances L252](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/routes/finances.ts#L252) · [finances L907](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/routes/finances.ts#L907) · [support L62](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/routes/support.ts#L62) · [mail-service L1349](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/mail-service.ts#L1349) · [finance-service L4618](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L4618)

### X6 · P2 · Traced — a retained bank authorization lacks a clear client recovery path

The API retains a successful authorization before saving accounts. A later failure can return a connection ID and completion instruction. The clients report an uncertain or failed connection without offering that saved completion. Repeating bank authorization is especially confusing after a lost response.

Offer an authenticated status and resume action using the existing receipt. Reconcile by owner when the response was lost and distinguish a terminal duplicate from a recoverable failure. **Check** interrupt after exchange, resume from a new session and verify one exchange, one linked account set and an honest terminal state.

[finance-service L5892](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.ts#L5892) · [bank-link L52](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/bank-link.tsx#L52) · [plaid-connect L104](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/plaid-connect.tsx#L104) · [finances L1033](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/packages/api-client/src/features/finances.ts#L1033)

### X7 · P2 · Traced — duplicate accounts can be indistinguishable on mobile

Two records can share name, institution, mask and added date. The native keeper picker displays these without the stable differentiator used on web. A person can stop tracking the wrong one even with a valid server preview.

Show a short, collision-safe local reference in the picker, comparison, final confirmation and accessible labels. Keep the contract’s local-only stop and history preservation. **Check** identical display fields, matching ID suffixes and one account carrying unique history.

[account-duplicate L136](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/mobile/src/features/finances/account-duplicate.tsx#L136) · [account-duplicate-dialog L69](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/account-duplicate-dialog.tsx#L69) · [finance-source-lifecycle L78](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/docs/engineering/finance-source-lifecycle.md#L78)

## Shared code to consolidate

| Repeated decision | Where it should live | Preserve these distinctions |
| --- | --- | --- |
| Which cash counts and when it is current (A3–A6, S2) | One API account adapter feeding the domain’s role, ownership and signed-balance rules | Institution membership vs selected accounts. Visibility vs inclusion in a total. |
| What will happen before payday (S3–S6, B6) | Versioned schedules, actual matches and a planning-timezone calendar feeding named projections | A setup suggestion, a confirmed occurrence and a balance already reflecting that occurrence are different evidence. |
| What a transaction means (L2–L9, E1–E3) | Shared transactional commands for allocation, classification, relationship and receipt changes | Entry point, approval authority, actor and immutable original bank event must survive. |
| What counts as spending (S8, B1–B3, B7–B9, B12) | One contribution reader and date-scoped evidence, then distinct budget, pace, rollover and report calculations | Gross vs personal cost, pending vs posted, complete vs provisional, target vs actual. |
| Which decision is waiting (R1–R6, H2) | A typed work reference and version-bound manifest consumed by app, notifications and tools | A question, proposed change, approval, execution receipt and delivery receipt have different states. |
| How a retry is recognized (H1, H3, X6) | A request identity bound to owner and payload, with lookup and recovery specific to each action | A retained bank exchange cannot be replayed like a message. Registration is separate from host execution. |

**Implementation order.** First add failing behavioral tests around the affected paths. Put the shared rule behind one existing API operation, compare results on the fixtures, then migrate each caller. Check historical records before enabling anything that reinterprets money, approvals or evidence. Keep earlier decisions available for inspection and provide a correction path. Avoid a single rewrite of the entire Finance service.

## Verification and limits

The review followed the [Finance user journeys](finance-workspace-plan.md#4-user-journeys-and-acceptance-requirements) and [master plan](master-plan.md#epic-9--finance-platform-plaid-budgets-and-review-queue). The goal is a reliable daily answer that a person can inspect and correct manually or through authorized assistance. Preserve the person’s financial choices, the distinction between estimates and commitments, and the original evidence for every automated change.

Three independent read-only reviews covered ingestion, ledger and stewardship. The combined review traced domain, storage, API, tools, mobile, browser and Mac consumers. Evidence levels describe the specific behavior exercised. They do not measure prevalence in production.

| Focused checks on the pinned source | Files | Tests |
| --- | ---: | ---: |
| Domain projections and contracts | 37 | 545 |
| API services, routes and database integration | 60 | 905 |
| Mobile Finance | 19 | 796 |
| Web Finance | 92 | 1,113 |
| MCP Finance tools | 7 | 65 |
| **Distinct existing checks** | **215** | **3,424** |

**Test environment.** The first three selections ran under Node 26.9.0. Of 3,064 checks, 3,063 passed. The transaction display assertion at [page.sections.test L1125](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/features/finances/page.sections.test.tsx#L1125) also failed alone and in its file. An error toast about saving the layout and the transaction card both matched a page-wide list-item selector. The entire 60-test file passed on Node 22.23.3, the major version used by [CI](../../.github/workflows/ci.yml). Another 360 API and tool checks passed on Node 22. Scope the card assertion to the ledger and separately exercise storage failure and Sonner feedback at [data-table L190](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/web/src/components/data-table.tsx#L190). The source of the storage failure on Node 26 remains unverified.

**Additional synthetic probes.** These are separate from the table. The following recipes extend existing fixtures in a disposable database. The temporary tests are excluded from this documentation branch.

| Finding | Starting fixture | Observed result |
| --- | --- | --- |
| R2 | [finance-action-service.integration.test L1017](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-action-service.integration.test.ts#L1017) with 101 prepared items and bypass disabled | The returned review had 100 changes. After owner approval, 101 rows had categories. |
| A1 | [finance-provider-item-sync-service.integration.test L401](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-provider-item-sync-service.integration.test.ts#L401) with a delta for the omitted sibling, then an empty page on return | The second cursor committed, the sibling was current and its transaction was absent. |
| L2, L9 | [finance-service.integration.test L4501](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance-service.integration.test.ts#L4501) after the exact-cent breakdown | An old timestamp still saved a note. The category query omitted the transaction. |
| S3 | [recurring-occurrences.integration.test L205](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/apps/api/src/finance/recurring-occurrences.integration.test.ts#L205) with the same active pay confirmed between two identical occurrence reads | The income disappeared and its source was reported changed. |

Direct function probes also covered currency, sync states, payroll dates, the confirmation limit, month coverage, alias routing, CSV parsing, merchant keys, relationship provenance and the fixed-debt scenario. The examples in the findings specify the inputs to retain in regression tests.

**Review scope.** Under [acceptance policy revision 4](../engineering/acceptance-contract.md), AC-02 covers the daily financial decisions above. The [code standards](../engineering/code-standards.md) informed the review in four groups. CS-01–04 and CS-17 cover ownership and duplicate writers. CS-05–10 cover owner boundaries, approval, concurrent writes, provider recovery, stored evidence and privacy. CS-11–13 and CS-15–16 cover the accuracy of displayed states, recoverability, product language and documentation. CS-14 and CS-18 guide the focused tests. The probes demonstrate current failures. Implementation acceptance and release verification remain open for future fixes.

**What remains unverified.** This is a source and synthetic-data audit. It does not establish real bank recovery, production Mail coverage, live push or SMS delivery, host scheduling, device keyboard behavior, widget rendering, accessibility or actual customer impact. Before release, repeat the relevant interruption on a test connection and an actual device, verify account switches and denied scopes, and compare API, UI and tool results for the same dated fixture. No production mutation or release was part of this review.

**Boundaries checked.** Local bank disconnect intentionally preserves history. Limited historical coverage must remain honest. A native visualization fallback, an explicit simulation assumption and an authorized review bypass are not by themselves defects. Today’s separate Finance decision follow-up is already recorded in the [Glance payload notes](../issues/today/02-glance-payload.md). This audit adds no new authority to move money, share evidence or approve changes.

## December 12 follow-up

Rechecked the implementation on `cooper/finance-workspace-audit` at `8987ce67` on December 12, 2026. These are open findings against that version. The original 64 entries and their implementation map remain intact. The numbering below is local to this follow-up.

**Release criterion at the time of review — reproduce and fix cases 1 and 2.** An unpaid bill can disappear overnight. A deposit to savings can also end the checking forecast early. Both failures can make a shortfall look safe. Fix the shared calculation first, then protect what a person actually agreed to in setup, review and import. P1 means a misleading amount, loss of evidence or a write without informed consent. P2 means a narrower calculation, recovery or display defect.

### Nine reproduced failures

All amounts below come from synthetic inputs. File locations refer to the revision above. API paths are relative to `apps/api/src/`, domain paths to `packages/domain/src/finance/` and native screen paths to `apps/mobile/src/features/finances/`.

| Priority | Reproduction and observed outcome | Recommended change and regression check |
| --- | --- | --- |
| 1 · P1 | **Overdue rent disappears.** Confirm a versioned $1,300 rent schedule for Feb 14, 2027. On Feb 15 in New York, checking has $1,000 and payday is Feb 25. Occurrences still show $1,300 outstanding. Forecast says $1,000 safe, Glance says “You’re okay” and setup lists no remaining bill. Without a confirmed schedule version the estimate is withheld. | In API `finance/payday-read.ts` lines 226–274, include unresolved earlier obligations across the date boundary. Use remaining amounts and verify what is reflected in the balance. Withhold the estimate when that cannot be proved. Assert all three surfaces handle unpaid, partially matched, already reflected and voided occurrences without counting one twice. |
| 2 · P1 | **Savings shortens the checking forecast.** Confirm an inferred $4,000 Feb 18 paycheck deposited to savings. Checking holds $2,500 and owes rent of $1,300 on Feb 20. Only checking is a funding account. Forecast projects $6,500 and reports $2,500 safe through Feb 18, excluding rent. | In API `finance/payday-read.ts` lines 189–215 and 235–301, use the same spending account IDs for balances, payday selection, active budget selection and deposits. Keep other income in history. Test a savings-only paycheck, a split deposit and a change in account role. With no eligible payday, withhold the amount. |
| 3 · P1 | **An empty pay field submits $1.** Clear 1200 one digit at a time. “Confirm selected pay” stays enabled and submits 100 cents, the last valid prefix. The request passes schema validation. | In native `setup-flow.tsx` lines 1669–1706, track the visible text and its validity. Require a valid value or an explicit reset before confirmation. Check paste, clear, blur, invalid dates, bills and flexible spending. No request may use an invisible earlier value. |
| 4 · P1 | **Four unseen bills accepted.** With `qa+finance-setup`, complete the six account steps and choose “Review pay later.” The draft shows “4 bills found” without Rent, Con Edison, Verizon or Figma. “Use these bills” submits all four with `keep: true`, although each needs review. | In native `setup-flow.tsx` lines 394–400, 631–647 and 1327–1331 and API `finance/setup-draft-service.ts` lines 867–886, make every included name, amount and due date inspectable before consent. Preserve unreviewed items on defer. Reject changed or unseen items and test that a skipped step creates no user confirmation. |
| 5 · P1 | **Maintenance erases review evidence.** Seed three open cases for amount change, refund or reversal, and possible reimbursement. One all-outstanding maintenance pass rewrites each case in place as `unknown_merchant`, replacing its rationale. | In API `finance-service.ts` lines 2776–2839 and 8212–8243, match by reason family as well as transaction, and recheck under lock. Preserve specific evidence and any owner decision. Run twice with classification, correction and reimbursement open together and interleave a human resolution. |
| 6 · P1 | **An edited note defeats import matching.** Import an anonymous $20 Venmo purchase, change “Lunch” to “Work lunch” and reimport with a stable provider ID. The preview accepts a new row. The unchanged control is ambiguous. The reverse ID transition fails too. | Separate immutable source facts from editable notes in API `finance-csv.ts` lines 127–134 and 196–205 and domain `csv.ts` lines 146–153. Preserve the number of identical purchases. Hold uncertain matches for review across exports, including older rows without source evidence. |
| 7 · P2 | **Month-end rent drifts.** A Jan 31 monthly charge of $1,300 produces Feb 28 and Mar 28 in the fallback projection through Mar 29. The result is a $100 shortfall instead of $1,200 remaining. | In API `finance/payday-read.ts` lines 248–253 and domain `setup-draft.ts` lines 731–744, calculate each date from the original anchor as in API `finance/confirmed-bill-refresh.ts` lines 29–36. Assert Mar 31 after February, including leap years, for the 29th, 30th and 31st. |
| 8 · P2 | **Adjudicated duplicates return.** Link two identical $20 posted purchases as one event. Ledger health still counts one possible duplicate despite zero unresolved reviews. Maintenance then opens another duplicate case. | In API `finance/duplicate-postings.ts` line 13, compare representatives of confirmed economic events consistently in health, maintenance and period close. Keep a third unrelated identical posting detectable. Test unlink and rerun. |
| 9 · P2 | **Opposite transfers collide.** Import same-day anonymous Standard Transfer rows of +$20 and −$20 with the same bank. Reverse their order or reimport just the positive row. Preview reports a conflict. | Include provider direction before assigning anonymous ordinals in domain `csv.ts` lines 146 and 324 and API `finance-csv.ts` line 158. Reconcile older unsigned keys cautiously. Repeat the subset and reordered imports and retain conflicts for genuinely changed stable IDs. |

Cases 1, 2, 5, 7 and 8 used actual services with disposable PostgreSQL 16 databases and repository migrations. Case 5 started with the post-sync records. Cases 3 and 4 used the real React Native component, simulated API calls and the domain request validator. They prove the submitted payload. Persistence and physical keyboard behavior require separate checks. Cases 6 and 9 ran the importer against synthetic stored rows and checked preview results.

### Seven risks from code review

These paths need the following executable checks. Their severity is provisional until reproduced.

| Priority | Path and risk | Recommended change and acceptance case |
| --- | --- | --- |
| 10 · P1 | **Wrong currency label.** Web `apps/web/src/features/finances/page.tsx` lines 1648–1674, 3276, 3371, 3440, 3745 and 3805, `format.ts` line 2 and `apps/web/src/components/currency-input.tsx` line 24 use USD where the API can preserve EUR on a manual entry (`finance-service.ts` line 9399). | Carry the selected account currency through entry, list, detail and breakdown. Enter 50 EUR, save and reopen. No dollar sign should appear. Give unknown currency a neutral label and keep incompatible totals separate. |
| 11 · P1 | **Back navigation can undo ownership.** Native `setup-accounts.tsx` lines 219–248, 300, 319–330 and 510 and `account-preferences.tsx` line 165 can pair a stale enabled switch with the latest revision after “Shared with someone?” excludes an account. | Rebase untouched fields on return, and bind edited fields to the revision originally reviewed. Return and press Done without changing the switch. The account must stay excluded without an assertion of full ownership. Also test a simultaneous second edit. |
| 12 · P2 | **A confirmed account role is hard to correct.** Native `setup-flow.tsx` lines 185–187 and `account-editor.tsx` lines 144–150, web `accounts-page.tsx` lines 334–345 and API `finance/account-service.ts` line 256 expose broad account kinds while validating a more specific existing role. | Provide a versioned role correction and validate kind and parent together. Switch checking to savings, then test invalid debt and parent combinations. Refresh funding eligibility immediately. |
| 13 · P2 | **A paycheck can move silently.** Native `setup-pay.tsx` lines 222–225 and 505–515 cannot distinguish two equally named accounts and can substitute the sole remaining account after the chosen ID disappears. | Share the account comparator, add institution and masked suffix, and require reselection on removal. Test two “Checking” accounts, numbered labels, a refresh and a removed selection. Preserve a valid selection by ID. |
| 14 · P2 | **A paused source can be impossible to resume.** Native `setup-flow.tsx` lines 1470, 1533 and 1696 hide a missing next date while API `finance/setup-draft-service.ts` line 731 requires it for regular pay. | Show an editable empty date for a resumed regular source. Confirm only after a valid future date. Test irregular income separately. |
| 15 · P2 | **Manual entry visibility differs by client.** Native `accounts.tsx` line 99, `spending.tsx` line 525 and `account-actions.tsx` line 106 can expose creation where web and agent tools honor the visibility preference. | Apply the shared eligibility decision to every creation entry point. Exercise Hide, Auto and explicit visibility with and without a connection. Preserve access to existing manual records. |
| 16 · P2 | **The Mac widget can be a day ahead.** In `apps/desktop/macos/`, `Widgets/FinanceWidgets.swift` lines 182, 200 and 213 and `Sources/PersonalOsNative/FinanceGlance.swift` lines 183–214 and 309–314 use the device calendar for a planning date. | Carry the owner’s time zone through the snapshot. At 01:00 UTC on Dec 8, 2026 a New York owner with a Tokyo device should see a Dec 8 payday as tomorrow. Test cache reload and daylight saving boundaries. |

### What the ten test users cover

The table captures the catalog **before** remediation. See [the current fixture catalog](../engineering/qa-fixtures.md) for the current personas and behavior.

**All ten users are accessible. None provides a healthy confirmed payday out of the box.** In a clean, isolated Compose environment, each login returned the expected owner. The identity endpoint and twelve Finance reads per user succeeded. They covered onboarding, Glance, setup draft, health, accounts, position, snapshot, forecast, income streams, recurring items, profile and budget status. A second load produced the same 105 nonempty table and user counts. That check measures repeatability of counts only.

These are the local parts of the synthetic `@nohmi.test` addresses in `apps/api/src/qa/fixtures.ts` lines 118–210. Counts are for December 12. Coverage means active transaction coverage records. A zero can be intentional.

| Test user | Accounts | Active postings | Coverage | Intended use and observed limits |
| --- | ---: | ---: | ---: | --- |
| `demo+full` | 4 | 170 | 4 | Rich ledger, active and proposed plans, four review cases. Finance setup complete, pay unreviewed, no usable payday. |
| `qa+loaded` | 4 | 9 | 0 | Incomplete plan and limited history. Finance setup complete, pay unreviewed. |
| `qa+finance-setup` | 6 | 36 | 0 | Linked accounts awaiting Finance setup. One inferred paycheck and four bills needing review. Use for case 4. |
| `qa+recovery` | 4 | 9 | 0 | One account needs reconnection. Unknown currencies and incomplete synchronization also affect the verdict. Cannot isolate one recovery cause. |
| `qa+empty` | 0 | 0 | 0 | Ready app with empty Finance. Keep empty. |
| `qa+onboarding-new` | 0 | 0 | 0 | Welcome step. Keep empty. |
| `qa+onboarding-google` | 0 | 0 | 0 | Google connection step. Keep empty. |
| `qa+onboarding-apple` | 0 | 0 | 0 | iCloud connection step. Keep empty. |
| `qa+onboarding-finances` | 0 | 0 | 0 | App onboarding at the Finances step before linking. Use `qa+finance-setup` for the linked flow. |
| `qa+onboarding-ready` | 0 | 0 | 0 | App onboarding at the ready step. Keep empty. |

**Calendar check.** Reseeded the full catalog in a disposable PostgreSQL 17 database at four instants. These covered Dec 12, 2026, New Year’s Day 2027 in New York, the March 14, 2027 daylight saving transition and Feb 29, 2028. Read setup, Forecast and Glance for all 40 combinations. Every date had the same twelve gaps.

- **Pay and funding** lacked an amount in both Forecast and Glance for the same user, multiple pay candidates, a confirmed payroll switch, a job change, concurrent jobs and a split deposit. Each populated user had one unreviewed stream.
- **Ledger and recovery** lacked a known non-USD account, a reimbursement, a transaction with multiple active allocations, an account gap, an occurrence match and a period review. Unknown currency is already present.

These gaps describe the named users. Individual tests construct some of these states independently. The planner reload integration test in `apps/api/src/qa/finance-planning.integration.test.ts` line 22 selects five users and omits linked setup. The routine refresh in `apps/api/src/qa/fixture-clock.ts` targets only the full demo. Re-seeding a date does not prove that an existing, edited account ages correctly.

**What to add first**

1. Provide one fully reviewed, current, funded example with exact expected cents, a known payday, paid and unpaid bills and a matched payment. Compare setup, Forecast, Cash Flow and Glance for the same owner, including the first minute after midnight. Keep a separate deliberately unreviewed example and the six clean starts.
2. Build reproducible variations on the linked setup fixture. Use identical dates and amounts for a processor change and a new job. Require one explicit choice, retain the right job identity and history, and verify the answer survives refresh, correction and retry. Include concurrent jobs, a split into checking and savings, a final old deposit and a non-pay credit. Assert gross and estimated annual take-home are labeled separately, rounded only for display, and the payday amount stays hidden before confirmation.
3. Add independently selectable ledger and recovery cases for cases 5–9, partial reimbursements, mixed and unknown currencies, reconnect, missing coverage, schedule matches and period close. Verify exact changes and reversals through API and UI. Avoid layering several blockers on one account when the check depends on a particular recovery action.
4. Choose a coherent income convention for the full demo. History uses the 1st and 15th in `qa-finance-history.ts` line 50. The active stream uses $4,125 every two weeks in `qa-fixtures.ts` lines 1850–1862. Planning uses $8,250 per month in `qa-finance-planning.ts` lines 104 and 313. A 26-paycheck annual average is $8,937.50 per month. If $8,250 is the conservative two-paycheck baseline, label it and test three-paycheck months explicitly.
5. Replace dated expectations in `.agents/skills/personal-os-qa/references/finances.md` with a pinned date or computed expectations. The runbook expected $3,064.16 and one judgment. The fresh demo showed $338.16 in partial spending and four review cases. Net worth agreed. Define the scope of each metric before comparing it.

### Local Finance verification

There are fast, useful suites but no checked-in Finance command that combines the user catalog with the product scenarios. Times below are wall clock on this Mac with Node 22 and local Docker, with images cached. They are observations, not budgets.

| Check | Evidence from this audit |
| --- | --- |
| Fixture, calendar and planning tests | 13 passed across 6 files in 14.45 seconds. |
| Finance domain, setup UI, Glance, setup service and payday reads | 720 passed across 44 files in 29.22 seconds. |
| Isolated fixture checker with calendar dates | 40 combinations in 13.12 seconds. Its strict mode returned exit code 2 for the twelve missing scenarios. |
| Combined focused tests and fixture checker | 733 passed across 50 files, followed by 40 checks in the same run. Total 73.23 seconds. Default mode reports gaps without failing the run. |
| Real local sign-in and read requests | 10 logins and 130 successful authenticated reads in 5.06 seconds including logout. |
| Browser smoke check | Full demo at Overview, Accounts and Cash Flow. Opened a checking account by keyboard. No horizontal overflow observed in the checked Cash Flow views at 1280 × 720 and 390 × 844. Browser console reported import cycles including the accounts page and workspace header. Separate the shared header dependencies and check cold route loading. |
| Earlier full verification at the same application commit | 12,564 tests and 26 Finance browser cases passed. The full browser run included an unrelated flaky public documentation test and 11 skips. The new negative probes are outside that suite. |

Run the focused checks from the repository root in Bash or Zsh. Use the Docker context line for a local Docker Desktop socket if the test runner cannot find it.

```sh
export DOCKER_HOST="$(docker context inspect --format '{{.Endpoints.docker.Host}}')"
export VITE_API_BASE_URL=""
pnpm exec vitest run apps/api/src/qa-{fixture*,finance*}.test.ts
pnpm exec vitest run packages/domain/src/finance/ \
  apps/mobile/src/features/finances/setup-flow.test.tsx \
  apps/api/src/finance/{glance-service,setup-draft-service}.integration.test.ts \
  apps/api/src/finance/payday-read.test.ts
pnpm test:e2e e2e/finance
```

The initial audit used a standalone `finance-qa.ts` diagnostic. The [checked-in replacement](#reproduce-locally) now covers the full catalog. Run `pnpm qa:finance --quick --calendar --strict` for the combined check. Omit `--quick` for the fixture check alone. Strict mode fails on missing cases. It migrates a disposable local PostgreSQL database, uses real setup, Forecast and Glance reads and checks basic persona invariants. Presence of a row or amount does not establish the correct outcome. It does not run the separate HTTP, browser or nine failure probes.

**Local startup issue.** The existing worktree failed at `pnpm fixtures:load` after 163 seconds with an unhealthy API. Logs reported a migration history mismatch. The applied checksum for `0189_finance_source_recovery` (now `0190_finance_source_recovery`) matched the older branch version at `3ef6a7bf`. The file changed in `7a1894dc`. A fresh detached worktree at `8987ce67` loaded in 35.63 seconds and reloaded in 22.76 seconds. This isolates a local upgrade hazard. It does not establish a production mismatch. The original database was preserved. Only the disposable QA worktree and its own synthetic environment were removed.

Use a new worktree for a clean manual session if local history diverged. Fixture loading resets named users. Choose an unused path and keep the original volume. Stop the temporary runtime from that same new directory when finished.

```sh
git worktree add --detach ../finance-qa-local HEAD
cd ../finance-qa-local
pnpm fixtures:load
pnpm env:status
# After the session
pnpm env:stop
```

**Recommended verification changes.** Make the first nine cases permanent regression tests. Package the fast suite and date matrix as a repository command, then add a separate signed-in smoke suite for every named user and both web widths. Gate the smoke suite on semantic amounts, ownership, transition identity and review outcomes. Report the first migration mismatch and a safe isolated setup path immediately on startup. Compare applied checksums before promotion and use forward migrations for any shared history. Never rewrite an applied checksum to silence the guard.

**Limits.** This was a local synthetic-data audit. It did not exercise live financial providers, production migrations, physical device keyboards, native widget rendering or every signed-in screen on every device. The browser checks cover selected routes for the full demo. The four dates exercise fresh loads. Provider replay, midnight rollover with user edits, keyboard focus under rotation and assistive technology still need live checks.

## December 12 implementation and checks

The follow-up numbers in this section refer to the December 12 review above. The migration journal still begins with every entry from `origin/main` at `409f1dad`. All ten additional snapshots point to the preceding snapshot. No applied database history was rewritten.

| Findings | What changed | Regression evidence |
| --- | --- | --- |
| 1, 2, 7 | Reserve outstanding bills across midnight. Only income funding spending accounts sets the checking horizon. Keep the original due-day anchor through short months. | PostgreSQL tests exercise overdue rent, deposits to savings, partial settlement and a Jan 31 schedule through March. |
| 3, 4, 11, 13, 14 | Validate the visible pay fields, show the actual bills before acceptance, retain ownership decisions and require a valid destination and next date. | Native setup tests cover clearing the last digit, six accounts, indistinguishable labels, removal, resuming paused income and over 50 bills. |
| 5, 8 | Keep correction and reimbursement evidence independent of categorization. Honor adjudicated duplicate links when maintenance runs again. | Service tests replay maintenance and verify the remaining open cases and ledger health. |
| 6, 9 | Match imports using the original posting evidence and direction. | CSV regression tests vary edited notes, newly supplied provider IDs and the order of opposite transfers. |
| 10 | Use the recorded account currency throughout entry, splits, balances, details and lists. Keep missing units explicit. | EUR save and reopen tests and narrow browser checks cover the date, amount, category and unknown currency caption. |
| 12, 15 | Expose role corrections with revision checks. Validate proposed vault parents under the same lock. Apply manual-creation preferences at each native entry point. | Tests include a role change that would turn a chosen parent into an inferred child, an invalid debt parent, hidden manual actions and direct links. |
| 16 | Use the owner's calendar for current and cached Mac widget dates. | Swift tests compare New York and Tokyo dates and exercise daylight saving and cache reload. The extension compiled locally. |

### Findings from the next review

- **Overlapping pay labels.** Ordinary refresh used to create a new active source from a differently capitalized saved label. Match the normalized label and account, preserve provider reference numbers, and keep ambiguous historical matches out of the active total. The same deposits can represent a new employer or a new processor. Only a person's answer distinguishes them.
- **A premature balance on Today.** Before bill review the setup draft reserved $1,650 of rent while Today showed $8,425. The direct pay review now opens the marked draft when an outstanding candidate is due. Today waits for bill review. In the iOS simulator the confirmed result was $6,775.34, with a single current payroll provider on reopening. Concurrent reads also exposed a serialization failure. Six simultaneous reads now return the same result and change history. A second simulator run reached the correct Today balance directly after bill review, without relaunching.
- **Older schedules.** A single 366-day query stopped returning estimates once a bill had been scheduled for a year. Read adjacent windows within one snapshot, recheck reversals and withhold a verdict when evidence is incomplete. The internal bound is ten windows, 5,000 occurrences and 10,000 match events. The public range limit stays at 366 calendar dates.
- **Several paydays.** An approved later payday can have another deposit before it. Compute the lowest balance, with payments first on a shared date. The regression case yields $1,000 available instead of a spurious $300 shortfall. Genuine shortfalls retain their amount on setup completion.
- **Stale bill decisions.** Adding a bill, undoing an edit or revisiting pay can change the revision behind a checkbox. Retain only still-current edits. Recheck changed pages and require a new read if refresh failed. Tests include 51, then 52, then 51 bills.
- **Web layout.** At 390 px the original Accounts recording had two visible headings, a separate action row and 36 px gutters. The shared header now owns the title and Detailed view. The first control moved from 225 to 116 px down the page and the gutters measure 20 px. The standalone Expo host still supplies its own title. At 320 px account names, search, range controls, amount labels and the chat composer must remain usable. The simulator recording also covers typing in a low field with the system keyboard open.
- **One conversation.** Opening Assistant with a previously expanded Finance sidebar could show a second conversation with its own draft. Full-page conversations now hide the secondary pane and its launcher. The regression tests restore the saved preference before navigation.
- **Alphabetical account lists.** The expanded web tools, mobile settings, setup, recovery and shared account selectors now use the same natural, case-insensitive order. An explicit sort choice overrides the default. Vaults stay under their parent and sort within that group. Display order leaves the selected account and original records intact.
- **Setup database reads.** A signed-in browser run exposed overlapping reads on one PostgreSQL connection. Configuration can still load independent sections in parallel. Within the guided setup transaction each read now finishes before the next one starts. A PostgreSQL test reproduced the overlap and checks that it stays fixed.
- **Fixture recovery.** Live refresh exposed duplicate inference during seeding and a PostgreSQL deadlock during replacement. Finance creation and the review answers now commit together. Retries recreate generated inbox references after a confirmed rollback. A retained schema without an applicable migration history gets an early diagnostic and a [safe worktree recovery path](../local-development.md).

### Pull request review

- **Pay and balance.** A second recurring paycheck with a future date requires a decision before showing money left, even with just three deposits or a variable amount. The plan omits an incomplete take-home total when a current source lacks a usable schedule. A pending credit already reflected by the bank can fall after payday and still needs to come out of the starting balance. Pending transfers use the bank’s debit or credit direction. An unknown direction withholds the result. Domain and PostgreSQL tests cover these cases.
- **Conflicting edits.** After a salary conflict, setup keeps the draft and shows the latest saved salary before accepting a deliberate replacement. A failed reload can be retried. Tests cover two editing sessions and the retry.
- **Keyboard access.** The Today ritual and Mail list editor use the shared scrolling sheet body. Component checks verify both use it. Device keyboard geometry still needs a physical phone check.
- **Ledger repair.** Several incomplete links can share a surviving posting. Keep all links intact for review and bind the preview to each competing record. The integration test changes the second link before confirmation and expects the stale preview to fail. Changed links or merchant evidence refresh unanswered reviews. A prior clarification or resolution stays with its original evidence and a new case opens for the changed facts. Repeated checks of identical evidence leave the decision intact.
- **Input handling.** Decimal answers and masked account suffixes use unambiguous patterns. The statement reader scans tags once and ignores unfinished script and style blocks. Tests include long malformed inputs.

### Reproduce locally

| Check | Command |
| --- | --- |
| Validate real service reads for every fixture in a disposable database | `pnpm qa:finance --strict` |
| Include the focused regression suite | `pnpm qa:finance --quick --strict` |
| Exercise December 12, New Year, the US spring clock change and leap day | `pnpm qa:finance --calendar --strict` |
| Verify route ownership and the Expo shell | `pnpm test:expo-routes` and `pnpm test:e2e:expo` |
| Sign in with each named user in Chromium at desktop and phone widths | `pnpm test:e2e:finance` |
| Exercise the full repository verification policy | `pnpm verify` |

The focused suite passed 807 tests in 52 files. All 20 users passed at all four dates. All 40 signed-in Expo web checks passed across the same 20 users at desktop and phone widths. The recovery cases verify the bank and reason in the connection prompt before snoozing it for that session. In a separate worktree-backed environment every login returned the expected owner and all 260 authenticated reads succeeded. Empty and early onboarding users intentionally keep their empty state. The catalog includes distinct scenarios for an undecided payroll transition, a processor switch, a new job, concurrent jobs, split pay, matched bills and partial reimbursement, CSV import, currencies, missing coverage and reconnect. See the [QA catalog](../engineering/qa-fixtures.md) for expected values and selection guidance.

The iOS walkthrough uses the local Expo build on an iPhone 17 Pro simulator with synthetic data. The browser walkthrough uses Chromium and the Expo compatibility host. These checks do not establish live provider behavior, physical keyboard behavior on every phone, production deployment or a migration on a shared database.
