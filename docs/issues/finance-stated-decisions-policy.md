# Settle the stated-decision policy for agents

Follow-up to PR 594 (`record_finance_stated_decisions`, `undo_finance_stated_decision`).
Decided by Cooper, Dec 17 2026: authorized agents record and undo the categories the person stated
without a per-call approval.

- [x] Both tools carry the `approved_rule` MCP policy, like `apply_finance_categorizations`,
      instead of `approve_each`. Scopes (`finances:read`, `finances:write`, `finances:execute`),
      the active grant, the owner's review bypass, the ledger guards and undo are unchanged.
- [x] Catalog test pins the policy and scopes for both tools.
- [x] `docs/mcp.md`, the implementation log, the MCP skill and the generated tool dictionary state
      the settled decision.
- [ ] Review and merge.
