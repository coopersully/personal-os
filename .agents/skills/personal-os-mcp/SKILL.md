---
name: personal-os-mcp
description: Build and review secure nohmi MCP tools and transports. Use when changing `apps/mcp`, adding a tool or resource, modifying agent-token scopes, or evaluating agent-initiated mutations.
---

# nohmi MCP

Apply the repository [tracking lifecycle](../../../docs/engineering/work-context.md#mandatory-tracking-lifecycle)
to assigned durable work; pure read-only use of this skill creates no tracking work.

Read `docs/mcp.md` and the agent-action section of
`docs/engineering/feature-ownership.md` before altering MCP behavior.
For a workspace status or maintenance surface, also read
`docs/product/workspace-stewardship.md` and
`docs/architecture/0004-workspace-stewardship.md`.
For personal context or semantic retrieval, also read `docs/product/user-knowledge.md` and
`docs/architecture/0005-user-knowledge.md`.
For the general SMS inbox, workspace notification intents, or Texting maintenance, also read
`docs/product/texting-operations.md` and `docs/architecture/0006-texting-inbox.md`.

## Preserve the adapter boundary

- Call the authenticated public API through `@personal-os/api-client`.
- Keep MCP stateless and free of reminder, calendar, provider, and audit rules.
- Do not call connectors, the database, or provider APIs from MCP.
- Keep HTTP requests isolated and forward only the caller's scoped agent token.
- Keep stdio credentials in environment variables; never expose tokens in tool
  arguments, logs, or tool results.

## Expose workspace intent without moving intelligence

- Target functional parity with the first-party app through typed, capability-specific tools. An
  appropriately scoped agent should be able to inspect and change workspace settings, notification
  channels, Texting enablement, maintenance guidance, rules, and ordinary domain material without
  screen scraping or a generic unrestricted settings object.
- Keep permission boundaries explicit. A settings-writing agent cannot change its own credential or
  scopes, infer permission from tool visibility, or use a broad settings grant to weaken stronger
  consent, privacy, approval, security, or account-ownership requirements.
- For a mature workspace, prefer `get_<workspace>_status` and `maintain_<workspace>` as the small
  high-level intent surface, plus `setup_<workspace>` or the shared setup plan when onboarding is
  nontrivial and granular tools for useful surgical operations.
- Treat maintenance as one domain-owned, durable stewardship turn—not a batch endpoint or a
  client-authored sequence of tool calls.
- Return readiness, freshness, backlog, questions, run state, review, advice, and recovery links
  from API-owned contracts. Do not calculate maintained state in MCP.
- Never embed the expert playbook, rulebook, retry order, learning behavior, or completion criteria
  in tool descriptions, prompts, or host-specific instructions.
- Keep workspace vocabulary normalized and low entropy. Preserve provider identity, capability,
  revision, and evidence, but do not make agents learn a separate workflow for each provider.
- Do not claim the conventional intent tools exist unless current discovery and tests prove they
  are shipped for that workspace.
- Treat `get_texting_status` and `maintain_texting` as target high-level general-inbox tools, not
  workspace tools. Keep routing and child-intent coordination in the API; MCP remains an adapter.

## Show the agent everything the app shows

Cooper's rule: the MCP tooling must be as good an interface as the UI and show everything it
shows (code standard CS-19).

- A count, blocker, queue or "N need attention" message ships with the items behind it: the full
  list, or a total plus `nextOffset`/`nextCursor` the agent can follow to the end.
- Never pick a representative (`items[0]`, `find`, "Review transaction X") for a blocker,
  recovery hint or recommended operation when several items share it. Point to the whole stack.
- No silent caps. A `limit` without a total and a continuation hides work. Default list filters
  to what the app shows (for example, pending reviews) and let the agent ask for more.
- When the app shows a stack of decisions, give the agent the same stack and a typed batch tool
  to answer it. Record decisions the person stated to the agent as agent-actor, owner-decided,
  with their words and time (as `record_finance_stated_decisions` does). Never relabel them
  as in-app decisions. Approvals and declines that policy reserves for the owner stay owner-only.
  Route such a write through the same ledger guards as the equivalent agent write, require the
  workspace's execute scope and the same standing consent (an `approved_rule` policy, not a
  per-call `approve_each`), and make its undo exact: restore every changed field, and refuse
  when the record changed after the decision.
- Add a regression test with more items than the old representative or page.

## Add a tool safely

1. Add or verify the API contract and its authorization scope first.
2. Implement a focused module in `apps/mcp/src/tools` and register it from the
   server composition root.
3. Add the tool to `apps/mcp/src/tool-catalog.ts` with its domain, workflow
   stage, policy, read/write posture, least-privilege scopes, and whether it is
   a visual entrypoint. A tool without a catalog record must fail at startup.
4. Describe inputs precisely and preserve API authorization errors rather than inventing separate permission
   rules in MCP.
5. Add typed-client tests that prove full catalog coverage, output metadata,
   the least-privilege scope view, and the read-only view. A token must not
   discover a capability it cannot use.

## Design progressive disclosure

- Start hosts with `get_nohmi_context`; keep identity, time, readiness, scopes,
  available tools, and first-party links in that one orientation result.
- Model a workflow as `context → inspect → prepare → commit → verify/recover`.
  Prefer preview tools to boolean `dryRun` flags for consequential changes.
- Keep tools focused and composable. Do not create a generic multi-domain
  action tool to reduce the tool count.
- Use `nohmi://` templates for reusable context and `ui://` only for compact MCP
  Apps. Every visual entrypoint must retain useful text and structured output.
- Advertise prompts only when their prerequisite read scopes are present.
- Do not expose MCP Tasks until the API owns a durable handle, progress,
  idempotency/reconciliation rule, and terminal recovery contract.

High-level workspace tools retrieve purpose-bound User Knowledge through the API. Surgical
knowledge search applies scope, purpose, sensitivity, time, and status filters before semantic
similarity; MCP never assembles a hidden global memory dump or turns confidence into authority.
Fine-grained per-agent controls over what enters each external model host's context are a deferred
future capability; use current credential scopes and purpose-bounded API results without claiming
that later control surface exists.

## Keep one result and annotation contract

The tool surface supplies all four standard annotations and the shared output
schema. Feature callbacks return `result`, `ok`, or a structured API `error`;
the surface adds `_nohmi` domain, stage, policy, read-only state, and work-surface
links. Do not add a domain-local envelope, omit text fallback, or treat
annotations/UI metadata as authorization.

Use the original feature annotation when it is more precise. Optimistic-lock
mutations and uncertain provider effects are usually not idempotent, even when
their input resembles a PUT or update. A reversible trash action can still be
destructive for host UX. External side effects are open-world; cached reads and
local drafts are closed-world.

## Treat mutations as policy decisions

Every mutation is `read_only`, `preview`, `approve_each`, or `approved_rule`.
Use the API's policy decision and audit behavior; never infer an approval,
permanent financial categorization rule, or provider capability locally. Keep
source references and actor/policy audit data intact.

For multi-workspace requests, preserve verified child successes and return failed, blocked, or
uncertain siblings exactly. Do not invent cross-provider atomic rollback or collapse partial
completion into a success result.
