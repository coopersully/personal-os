# Mail chat shows which agent answered

Follow-up to [PR 615](pr-615-mail-channel.md): workspace channel replies already carry `author`
(the agent the message speaks as, such as `mail`) and `answeredBy` (the registered run that
answered, such as "Mail agent on Codex", or null). This slice shows them in the Expo app's Mail
chat and keeps them on every agent read path. Spec: [workspace agents](../specs/workspace-agents.md);
design rule: [brand kit, Workspaces and agents](../design/brand-kit.md#workspaces-and-agents).

## Tasks

- [x] Mail chat (`ManagerConversation workspace="mail"`) shows the workspace identity above each
      agent message: the solid workspace icon in its workspace color and the name ("Mail";
      the coordinator shows as "nohmi")
- [x] A quiet caption under an agent reply names the run: "Answered by Mail agent on Codex";
      omitted when `answeredBy` is null or blank
- [x] Accessibility: the byline is one element labelled "Mail, answered by Mail agent on Codex"
      (or "Mail"); the visual caption is hidden from screen readers so it is read once
- [x] Person messages and the main Agent Chat (no `author`) render unchanged
- [x] Icons come from the mobile icon registry (`mail`, `finances`, `tasks`, `calendar`, `agent`)
- [x] MCP parity: `process_workspace_chat` / `process_mail_chat` already return `author` and
      `answeredBy` in `recent` and `reply`; the coordinator's `load_workspace_instructions`
      channel excerpts dropped them and now keep them (`coordinatorChannelsSchema` gains optional
      `author` and nullable `answeredBy`)

## Verification

- `pnpm exec vitest run apps/mobile/src/features/manager apps/api/src/agents/coordinator-host-service.test.ts apps/api/src/openapi.test.ts`
  — 8 files, 57 passed (includes 7 new tests: Mail attribution with and without `answeredBy` and
  its accessibility label, main chat without a byline, four `agentAttribution` cases, coordinator
  excerpt parity)
- `pnpm exec vitest run packages/domain apps/mcp` — 110 files, 1470 passed
- `pnpm exec tsc -p apps/mobile --noEmit`, `pnpm exec tsc -p apps/api --noEmit`,
  `pnpm exec tsc -p packages/domain --noEmit` — clean
- `pnpm exec biome check` on changed files — no errors (pre-existing `useTemplate` infos only)
- `node scripts/check-icon-contract.mjs` — clean

## Follow-ups

- [ ] Finance channel: `apps/mobile/src/features/finances/conversation.tsx` reads the separate
      Finance conversation store (`authorKind: "user" | "agent"`, labelled "nohmi"), which carries
      no `author` / `answeredBy`. Apply the same byline once Finance moves onto the shared
      workspace chat turn (PR 615's open slice).
- [ ] Coordinator integration test (`integration/workspace-agent/coordinator.integration.test.ts`)
      could assert `author` / `answeredBy` on a seeded agent reply; covered here by a unit test.
- [ ] Device QA of the byline in light and dark mode on iOS and web.
