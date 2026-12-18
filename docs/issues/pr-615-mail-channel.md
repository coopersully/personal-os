# PR 615: Mail on process_workspace_chat and the shared loader

Slice 4d of [workspace agents](../specs/workspace-agents.md) (§3, §4). Stacked on #531.
PR: https://github.com/coopersully/personal-os/pull/615 (draft).

## Tasks

- [x] `process_workspace_chat { workspace, ... }`: claim pending channel messages once, reply as
      the workspace's agent, labelled with the run that answered
- [x] Shared HTTP turn `POST /v1/workspaces/:workspace/chat/turn`; Mail served, others 404
- [x] `process_mail_chat` and `/v1/mail/chat/turn` kept as thin aliases over the shared turn
- [x] Mail bootstrap loads `load_workspace_instructions` with `workspace: "mail"` (instructions v5);
      `load_mail_host_instructions` kept as an alias
- [x] Exact scopes kept: a Mail host claims and replies only in the Mail channel; coordinator and
      Finance grants are refused
- [x] OpenAPI, api-client, operation definitions, tool catalog, generated tool dictionary
- [x] Tests: generic claim/reply, alias parity, refusing another workspace's channel, loader parity
- [x] The Expo app renders `author` / `answeredBy` in Mail chat ([checklist](pr-mail-answered-by.md))
- [ ] Finance chat moves onto the shared turn (separate slice)

## Verification

- `pnpm exec vitest run integration/workspace-agent/mail.integration.test.ts integration/workspace-agent/workspace-chat.integration.test.ts integration/workspace-agent/coordinator.integration.test.ts integration/workspace-agent/operation-cases.test.ts apps/api/src/openapi.test.ts`
  — 45 passed
- `pnpm exec vitest run apps/mcp packages/domain packages/api-client` — 1653 passed
- `tsc --noEmit` clean for domain, api-client, api, mcp, web, integration; biome clean on changed files

## Rollback

Mail v5 tells the owner's subscription listener to call `process_workspace_chat`. That
listener lives in the owner's Claude or Codex setup, so rolling nohmi back past this PR does
not rewrite it. After a rollback, scheduled runs load v4 and keep answering, and queued
messages stay queued, but between-run wakeups stop until the listener is switched back to
`process_mail_chat` or a release with `process_workspace_chat` is restored. The rollback
step is: switch the listener to `process_mail_chat` (it stays an alias on this release, so
the switch is safe to make before rolling back).
