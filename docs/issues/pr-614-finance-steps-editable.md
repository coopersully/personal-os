# Editable Finance agent steps

[PR #614 — Finance steps editable](https://github.com/coopersully/personal-os/pull/614). Markdown is the task record for this effort. Source: [workspace agents §1 and §3](../specs/workspace-agents.md#3-one-instruction-loader), row 7 of [the issues table](../specs/workspace-agents-issues.md). Follows [#607](pr-607-finance-steps.md).

Branch `claude/finance-steps-editable` is built on `claude/workspace-agents-finance-channel-switch`
(#530) merged with `main`, because its migration `0228_workspace_agent_step_overlays` (journal
idx 33, snapshot 0033) follows that stack's 0226 and 0227. It lands after #529 and #530.

- [x] Per-person overlay in `workspace_agent_step_overlays` (user, workspace, overlay, version); no
  existing per-user JSON column fit and `domain_profiles.preferences` is agent-writable.
- [x] Domain schemas: overlay, update input, view; locked set `chat`, `connection`, `maintenance`,
  `budget` with the reason in code and the spec.
- [x] Rendering applies the overlay; the person's text is fenced in `<person_step>` tags behind a
  guard that it never authorizes anything; default output unchanged (SHA-256 pinned).
- [x] Load path renders the overlay in the same transaction as the served receipt.
- [x] `GET`/`PUT /v1/finances/agent-steps` with optimistic versions, human-only writes and audit.
- [x] `get_finance_agent_steps` MCP read tool, catalog, capability manifest, operation exception for
  the human-only write, generated tool dictionary and OpenAPI.
- [x] iPhone: Finance agent steps screen from Finance automations; switches (locked disabled), tap
  to reword, Add a step; silent saves, one Sonner toast on failure.
- [x] Tests: overlay unit, API integration, MCP integration through the hourly pack, mobile screen.
- [ ] Web settings screen for the same steps.
- [ ] Serve the Finance pack through `load_workspace_instructions`.

## Evidence

- `pnpm exec vitest run apps/api/src/finance/automation-prompts.test.ts` — 17 passed.
- `pnpm exec vitest run apps/api/src/finance/agent-steps.integration.test.ts integration/workspace-agent/finance-agent-steps.integration.test.ts` — 4 passed.
- `pnpm exec vitest run apps/mobile/src/features/finances/agent-steps.test.tsx` — 6 passed.
