# Calendar agent (workspace agents slice 9)

Spec: [workspace agents](../specs/workspace-agents.md) §7 and "Who owns what"; row 9 of
[the issues table](../specs/workspace-agents-issues.md). Branch `claude/automations-calendar`.
Draft only; never merged without review.

## Decisions applied (Cooper, December 8)

- Calendar owns fixed-time events and every time clash. It reads Mail, Tasks and Reminders and
  writes only Calendar. Mail never creates events.
- It adds an event only when Mail shows an agreed or given time, never picks a time, and every
  added event has Undo. It asks in the Calendar channel before anything that reaches other people.
- Clashes across Mail, tasks and events are yes/no decisions in the Calendar channel.
- Sunday plan: Tasks picks what, Calendar picks when. No hook exists yet; documented in the pack.

## Tasks

- [x] Registry: `calendarHostScopes` (calendar read/write, mail read, tasks read, reminders read),
      exact rule, hourly triggers; `isCalendarHostScopeSet`.
- [x] Shared host: `exactGrant` option (Calendar and coordinator refuse broader grants);
      `asHost` binds agent writes to the live registration.
- [x] Calendar host config, hourly pack (v1, seven steps), install text and bootstrap.
- [x] `process_workspace_chat` / `POST /v1/workspaces/calendar/chat/turn` served for Calendar;
      person-side `GET /v1/calendar/chat`, `POST /v1/calendar/chat/messages`.
- [x] `calendar_agent_events` table, migration `0230_calendar_agent_events` (journal idx 35,
      snapshot 0035); baseline table count 222.
- [x] API: register, cancel, instructions, add event from Mail, list, Undo, surface clash;
      OpenAPI entries.
- [x] MCP: Calendar variants of `register_workspace_agent`, `load_workspace_instructions`,
      `process_workspace_chat`; new `add_calendar_event_from_mail`, `surface_calendar_conflict`,
      `list_calendar_agent_events`, `undo_calendar_agent_event`; operation definitions; regenerated
      `docs/engineering/workspace-agent-tools.md`.
- [x] iPhone: "Add the Calendar agent" on "You're set up"; `/calendar/agent` screen (share setup
      message, disconnect, "Added for you" with Undo through Sonner).
- [x] Tests (below).

## Verification

- `pnpm exec vitest run integration/workspace-agent/calendar-agent.integration.test.ts`: 3 passed
  (registration and exact scopes, instruction load, chat turn; event only from agreed Mail time,
  once per message, Undo, refusal of `other`, attendees, another owner's message, profile switch
  off and a cancelled registration; clash asked once, decision in the stack, yes moves the event,
  task clash without a move, another owner's item refused, Mail grant refused).
- Existing workspace-agent and Calendar integration suites (mail, workspace-chat, coordinator,
  calendar, schedule proposals, workspace decisions, baseline migrations, app): passing; the Mail
  test now expects 403 for a Mail host on the Calendar channel instead of 404.
- `pnpm exec vitest run packages/domain apps/mcp packages/api-client apps/api/src/openapi.test.ts
  integration/workspace-agent/operation-cases.test.ts`: passing.
- Unit: `packages/domain/src/calendar-agent.test.ts`, `packages/domain/src/workspace-agents.test.ts`,
  `apps/api/src/calendar-agent-instructions.test.ts`,
  `apps/mobile/src/features/calendar/agent-screen.test.tsx`,
  `apps/mobile/src/features/briefing/setup-finished.test.tsx`.
- `tsc --noEmit` clean for domain, database, api-client, api, mcp, mobile, integration; biome
  clean (warnings only) on changed files. Full `pnpm verify` not run (draft, focused checks).

## Follow-ups

- Web Calendar channel and "Added for you" UI; the mobile Calendar workspace has no channel view
  yet (the API and MCP carry it).
- Sunday plan hand-off from Tasks once the Tasks agent (slice 8) exists.
- Person-editable Calendar steps (the Finance overlay table allows only `finances`).
- No `maintain_calendar` run record: the hourly pack has no maintenance runs yet.
- A provider event (Google/iCloud) clash can only be asked in chat; moving it would reach
  attendees or the provider and stays out of scope.
- Migration numbering: 0230 at journal idx 35 (snapshot 0035), after the Finance outbox (#632, 0229 at idx 34) merged first.
