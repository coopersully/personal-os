# Repair a finance account from the bank's history

[NOH-309](https://linear.app/nohmi/issue/NOH-309) and [NOH-310](https://linear.app/nohmi/issue/NOH-310).
Cooper asked for a repair that does what onboarding's year fetch does but heals an existing
account, plus other useful debug and heal tools.

- [x] Bounded `/transactions/get` window reader in the Plaid connector.
- [x] Durable `finance_account_repairs` record (migration 0198) with background preview.
- [x] Revision-fenced apply: additions and fill-ins only; conflicts and rows the bank no longer
      returns go to Review.
- [x] Ledger health repair suggestions.
- [x] Diagnosis tools: upkeep blocker, leftover accounts, missing source facts, stale balances,
      connection health, activity volume. API, typed client and MCP.
- [x] iPhone: Repair account action and Ledger checks suggestions with Sonner feedback.
- [ ] Store derived mail questions (NOH-310 item 3).
- [x] Web Repair account action on accounts that need attention.
- [ ] One production repair run recorded on a real account.
- [ ] Independent review, hosted CI, merge (orchestrator).
