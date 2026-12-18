# Finances

Finances went first (Grant call, Dec 3): it has the clearest acceptance criteria and a real tester.
Canonical engineering docs: [finance-workspace-plan.md](../../product/finance-workspace-plan.md),
[finance-workspace-audit.md](../../product/finance-workspace-audit.md) and the
`docs/engineering/finance-*.md` files. This page records the product decisions behind them.

## Purpose

- Finances answers **"Am I okay this week?"** as a verdict (Dec 4), built from: anything I need to
  know, overspending in a category, does it need something from me, am I under-spending, and how
  is my pacing.
- Goal: abstract money away. The agent handles it and says what it needs. "It either works or it
  doesn't."
- Target workflow, "the Light" (Dec 5): you never need to open it. A widget or Today says you're
  okay. Push only when the verdict flips. A 60-second payday stack is the only regular moment. A
  one-line month end.

Follow [F1–F3 and F9–F12](../../issues/master-plan/06-product-completion.md) for proposed
delivery checks. Keep complete history and export even for earlier manual or imported records.
Verify the [approval boundary](../../design/pages/finances.md#accepted-direction-approvals-and-finance-activity)
for each action. Tool parity grants no authority by itself.

## Decided

- Dec 4: keep forecast, goals, net worth, reimbursements and policies, shown as a customizable
  grid of tiles. Everything is customizable: what counts toward net worth, what "balance" shows,
  fixed vs flexible spending.
- Dec 4: "left to spend this month" knows whether rent is paid and excludes fixed costs.
- Dec 4 and 5: start clean on the old review backlog.
- Dec 5: budget period is customizable (calendar month, paycheck, weekly).
- Dec 5: heads-up triggers: a category on pace to go over, a bill before payday you can't cover,
  an item waiting more than 2 days.
- Dec 5: **no manual financial management.** Data comes only from synced accounts. Typing is
  allowed only for fixes and adjustments. Manual budgeting is out of scope.
- Dec 5: speed of sync matters most, then number of connections, security, cost. Build toward the
  Light in three layers into one ledger: Plaid webhooks plus sync on open as truth; bank purchase
  alert emails as provisional charges; an optional iPhone tap-to-pay Shortcut. These are offered
  in onboarding.
- Dec 6: receipts (photo or upload) are stored and linked to transactions; order emails (Amazon)
  link automatically. The bank amount always wins.
- Dec 6: onboarding has two parts: a required setup ending on a decorative "you're set up" screen,
  then an optional agent setup or straight to the workspace. Extras (Shortcut, bank alert emails)
  are guided and automated as much as possible.
- Dec 6 onboarding rules: real nohmi UI in mockups; nothing non-tappable looks like a button;
  sub-accounts are marked; "used for" is a pick and notes are separate; explain net worth plainly
  ("This money is yours"); read a year of history and never ask the person to review it; find
  yearly subscriptions; draft the budget and say why; ask goals and what the person is good or bad
  at; show fixed vs variable; flag untrackable lines before approval; the connect screen stresses
  nohmi never sees logins and can't move money; "Continue with Claude" at the budget step.
- Dec 6: card purpose never overrides what a charge is; alert and ask on mismatch. The owner can inspect notes. Agent access is limited to
  the authorized Finances agent.
- Dec 6: **"Spent this month" counts pending charges and subtracts refunds.**
- Dec 6: the same account must never be linked twice; duplicates are removed automatically.
- Dec 6: sub-accounts such as savings vaults are recognized at any bank and treated as buckets,
  not as real spending accounts.
- Dec 6 (with Jacob): priority per category and bucket decides where an overspend is covered from;
  bank-agnostic buckets with "you were paid, move X to Y now" prompts, and nohmi never moves money;
  if unsure, leave a charge Uncategorized and ask later; right-away one-tap questions plus a weekly
  review for bigger questions; no unhealthy options such as borrowing from next month.
- Dec 7: widgets and Siri, all ten answers as recommended: amounts hidden when locked; Verdict
  widget first on iPhone and Mac; Left to spend shows flexible categories only; "Can I afford
  this?" always says what is left afterwards; Siri cannot change a budget line; "I just spent $40
  at Target" creates a provisional charge; Live Activity, menu bar and combined widget come later.
  Finances takes 2 of the app's 10 Siri phrases: "Am I okay?" and "Can I afford this?".
- Dec 8: every decision asks a real question.
- Dec 9: data tools: progressively disclosed Spending, and Transactions with filters, sort, export
  and full table views.
- Dec 13 to 14: PR 578 (Codex) is the Finance base, kept as one PR with a reading guide. Audit
  fixes from the 533 stack are rebuilt on top.
- Dec 14: a repair tool that re-runs the year fetch to heal an account, plus diagnose and heal
  tools.
- Dec 14: transfer pairing must understand wording: moving between vaults differs from a
  withdrawal, ATM, debit purchase or fee. Make it automatic in upkeep.
- Dec 17: categories said out loud in chat are recorded as decisions without per-call approval.
- Dec 17: agents must be able to execute everything, including transfer pairing.

## Accepted defaults · December 18

- Automate evidenced bookkeeping within authority. Ask about ambiguous categories. Review
  budget changes unless an exact standing authorization applies. Missing evidence remains a blocker.
- Keep the chosen budget period. For irregular income add rolling cash flow, separate
  confirmed funds from conservative estimates and re-evaluate when deposits settle.
- Reset flexible lines. Carry over goals and set-asides. Assign surplus according to the
  person’s priorities. Cover overspend from buffer, flexible lines and then goals in
  ascending priority. Protect bills and future periods. Let people override the seven-day
  cutoff for starting the current month.
- Make stored money-habit notes visible, correctable and exportable to the owner.
  Optional investment insights report and flag only. No trades or money movement.
- The current Sunday check-in and treatment of unbudgeted spending remain tunable
  implementation defaults. Validate both during beta.

## Built (as of Dec 18)

- Guided setup on iPhone, accounts with a job each, mail scan for missed accounts, glance verdict
  and Safe to spend, Mac Finances widgets (PRs 461 to 489, 510, 512, 516).
- Plaid webhooks and sync on open; one shared rule for which accounts are spendable (463).
- Redesigned iPhone Finances with docked decisions and chat that folds a decision into an
  attachment (TestFlight builds 16 to 20).
- Transaction filters, chips and export; simpler Spending (536).
- PR 578: reconciled accounts, pay and spending across devices.
- Balance checks against transactions (628); questions limits and stated decisions (610).
- Repair account (NOH-309) and heal tools; first repair run filled direction and currency on about
  1,260 transactions.
- Transfer pairing for vaults, same-day duplicates and round-ups (605, 612, 629, 646).
- Upkeep ends with questions when owner-only facts are missing instead of failing (650).
- Open: PR 651 stores and infers commitments and a protection floor.

## Still open

- Remaining transfer reviews: Venmo (kept in review), a few legacy round-ups and grouped legs. See
  [docs/issues/finance-transfer-backlog.md](../../issues/finance-transfer-backlog.md).
- Per-bank purchase email steps; which banks email each purchase is not confirmed for every bank.
- iPhone Finances widgets and Siri phrases on the shared widget target (not built).
- Mail ingest must not trust forged Authentication-Results before Finances trusts bank alert
  emails.
