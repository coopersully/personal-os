# Tasks agent (workspace agents slice 8)

Spec: [workspace agents](../specs/workspace-agents.md) §8, "Who owns what", open decisions 1 and
6; row 8 of [the issues table](../specs/workspace-agents-issues.md). Branch
`claude/automations-tasks`. Cooper lifted the drafts-only hold on December 17, so this merges after
normal review.

## Decisions applied (Cooper, December 8)

- Tasks owns to-dos and deadlines. It reads Mail, Calendar and Reminders and writes only Tasks.
  Mail never creates tasks; Tasks finds them.
- To-dos found in Mail are yes/no cards in one decision stack; nothing is added without a yes.
- Close-out on evidence, "Yes, with Undo": the agent completes a task by itself when a record shows
  it is done, records the evidence, posts it in the Tasks channel and offers Undo. It never deletes.
- Stale tasks are asked as yes/no cards in the Tasks channel: drop or move the due date; no keeps.
- Sunday plan: Tasks picks which tasks, Calendar picks when.

## Overlap with PR #466

Open PR #466 (`claude/project-thread-mvwt5n-tasks`, "Task onboarding") adds a
`tasks-host-service.ts` copied from Mail. This branch does not build on or modify it: the Tasks
agent uses the shared registry and host (`createWorkspaceAgentHostService`) like Calendar. #466's
host service and `register_tasks_host` alias are superseded; its onboarding UI should rebase onto
`/v1/tasks/agent/*` or close.

## Tasks

- [x] Registry: `tasksHostScopes` (tasks read/write, mail read, calendar read, reminders read),
      exact rule, hourly triggers; `isTasksHostScopeSet`; the Tasks registry entry now has a host.
- [x] Shared host: `bind(tx, principal, host)` so a Tasks change and its record commit together;
      Tasks variants of `register_workspace_agent`, `load_workspace_instructions`,
      `process_workspace_chat` (operation definitions, permission resolver, MCP catalog).
- [x] Tasks service: optional in-transaction `confirm` on create, complete, cancel, reopen and trash
      (update already had one), so no card or close-out is recorded without its task change.
- [x] Tasks host config, hourly pack (v1, seven steps), install text and bootstrap.
- [x] `tasks_agent_items` table, migration `0237_tasks_agent_items` (journal idx 47, snapshot
      0047); baseline table count 229.
- [x] API under `/v1/tasks/agent/*`: hosts (register, cancel, instructions), channel (chat,
      messages), items, suggestions, close-outs, stale, answer, undo, week; OpenAPI entries.
- [x] MCP: `suggest_task_from_mail`, `close_out_task`, `ask_about_stale_task`, `plan_week_tasks`,
      `list_week_task_picks`, `list_tasks_agent_items`, `answer_tasks_agent_item`,
      `undo_tasks_agent_item`; regenerated `docs/engineering/workspace-agent-tools.md`.
- [x] Sunday plan hand-off: Calendar pack v2 reads `list_week_task_picks` and proposes slots in
      its report and channel answers; it still never writes Tasks.
- [x] iPhone: "Add the Tasks agent" on "You're set up"; `/tasks/agent` (setup message, disconnect,
      waiting cards in the shared `DecisionStack` with Undo in the Sonner toast, "Closed for you"
      with Undo).
- [x] Spec §8, build-order hold lifted, issues row 8.
- [x] Tests (below).

## Verification run log (December 18)

- `vitest run integration/workspace-agent/tasks-agent.integration.test.ts`: 6 passed (exact
  grant, tools, load, channel; Mail card once per message, yes/no, Undo by the answerer only, agent
  never answers its own card; close-out on Mail, ended event and completed reminder, refusals,
  replay, Undo, never re-closed after reopen, cancelled registration; stale drop and reschedule
  with Undo and expiry; Sunday picks read by the Calendar grant; refusals and Undo window).
  Service coverage from this file: 96% statements, 89% branches, 100% functions.
- Related integration: calendar-agent, mail, coordinator, workspace-chat, tasks, planning
  (workspace-agent); baseline migrations; workspace-chat, task-service edges, workspace decisions,
  schedule proposals (api): 12 files, 54 tests passed. The Mail test now expects 403 for a Mail
  host on the Tasks channel instead of 404.
- `vitest run apps/mcp packages/api-client packages/domain integration/workspace-agent/operation-cases.test.ts apps/api/src/openapi.test.ts`:
  146 files, 1697 tests passed.
- `vitest run apps/api/src/routes apps/api/src/app.test.ts apps/mobile/src/features/{briefing,decisions,tasks}`:
  75 files, 716 tests passed.
- Unit: `packages/domain/src/tasks-agent.test.ts`, `workspace-agents.test.ts`,
  `agent-operation-definitions.test.ts`, `apps/api/src/tasks/agent-instructions.test.ts`,
  `calendar-agent-instructions.test.ts`, `apps/mobile/src/features/tasks/agent-screen.test.tsx`,
  `apps/mobile/src/features/briefing/setup-finished.test.tsx`.
- `tsc --noEmit` clean for domain, database, api-client, api, mcp, mobile, integration. Biome
  clean (warnings only); import boundaries, icon, theme, feedback and brand contracts pass.
- Full `pnpm verify` not run (focused checks; CI runs the full suite).

## Review fixes (December 18, independent review)

- [x] A task the person reopened is never closed again: any close-out of an open task (Undo or
      reopened on the Tasks screen) refuses `close_out_task`, and a same-evidence retry is a
      replay only while the task is still completed at the close-out's revision.
- [x] The exact Tasks and Calendar grants change their workspace only through their own tools:
      `requireFeatureAccess` refuses general Tasks (tasks, lists, projects, sharing, settings) and
      Calendar (calendars, events) mutations with 403 for that principal; the MCP catalog hides
      those writes (and `answer_tasks_agent_item`) on the exact grant via `workspaceAgentOwn`.
      A broader grant is an ordinary agent and keeps them.
- [x] Close-out Undo reverses only its own change: a completed task at another revision is 409.
      A task already open is recorded as undone without touching it.
- [x] Evidence must be newer than the task (Mail received, event ended, reminder completed).
- [x] `list()` bounds waiting cards to the 100 newest (handled stays 50); app and MCP share it.
- [x] `create` documents that an idempotent replay skips `confirm` (the first create committed it).
- [x] iPhone: the cards query failing shows "Retry decisions", like "Retry agent setup".

## Verification run log (December 18, review fixes)

- `vitest run integration/workspace-agent apps/api/src/routes/support.test.ts apps/mcp`: 64 files,
  313 tests passed (new: reopened in Tasks then retried or new evidence refused, changed-revision
  Undo 409, evidence older than the task refused, Tasks agent 403 on general Task writes and
  hidden tools, Calendar agent 403 on general event and calendar writes and hidden tools).
- `vitest run apps/api/src/tasks/service.edges.integration.test.ts apps/mobile/src/features/tasks`
  plus domain and instruction unit tests: 24 files, 342 tests passed. Support unit test 8 passed.
- `tsc --noEmit` clean for api, mcp, mobile, integration. Biome: warnings only, all pre-existing.
  Tool dictionary regenerated: no change (it lists grants, not exact-grant hiding).

## Follow-ups

- Today: Tasks cards are on `/tasks/agent`, not yet in Today's glance or the cross-workspace
  decision queue (`composeWorkspaceDecisions` knows only schedule proposals for Tasks).
- Calendar turns the Sunday picks into slots only in its report and channel answers; making them
  schedule decisions needs the coordinator (which holds `today:publish`).
- Tasks channel view on iPhone and web (the API and MCP carry it).
- Person-editable Tasks steps (the overlay table allows only `finances`).
- Real consent for exactly these five scopes not yet tried end to end.
