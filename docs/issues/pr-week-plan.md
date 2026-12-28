# Sunday plan

Spec: [workspace agents](../specs/workspace-agents.md) section 8, "The week plan". Master plan
[P4 and P8](master-plan/03-intelligent-planning.md). Decided by Cooper: the Sunday plan is a
coordinator job, capped at about seven cards and half the free time (December 6 and 13).

## Behavior

- Works by hand from "Plan your week" in Tasks, with no agent.
- Tasks supplies what (the Tasks agent's picks, or due date, priority and age). Calendar supplies
  when. Each suggestion is one yes/no card on the shared stack.
- The coordinator prepares a week once, from Sunday noon through Tuesday.
- Nothing is scheduled before a yes, and the plan sends no notification of any kind.

## Tasks

- [x] Slot finder plans the current week, starts on the quarter hour and spreads tasks over days.
- [x] `week_plans` table and the Sunday setting, migration `0250_week_plans`.
- [x] Service and routes under `/v1/today/week-plan`; a yes rechecks that the time is free.
- [x] MCP `get_week_plan`, `prepare_week_plan`, `skip_week_plan`, `set_week_plan_automatic`.
- [x] Coordinator instructions v3.
- [x] "Plan your week" screen in the Expo app, linked from Tasks.
- [ ] See the coordinator prepare a real Sunday in production.
- [ ] Try the screen on a device.

## Choices made while building

- No calendar hold events. A task with a time already counts as busy in the plan, so a hold would
  duplicate it. This replaces the holds in draft PR 473.
- Tasks in shared Projects are left out, because a schedule card can only settle a personal task.
- When a task has no length, the plan asks for one instead of assuming it.

## Later

- The plan's midday reset and "move the draft to 3 pm?" (P4) are not part of this.
- `calendar-week-handoff.ts`, an unused preview reader, can be removed once nothing builds on it.

## Evidence

- `apps/api/src/today/week-plan.integration.test.ts` (PostgreSQL): order and reasons, the seven-card and
  half-time caps, yes, refusal of a filled time, Undo, skip and resume, stale calendars, agent picks,
  coordinator limits, and two clients at once. It also checks that no push event is written.
- `apps/api/src/calendar/week.test.ts`, `packages/domain/src/week-plan.test.ts`,
  `packages/api-client/src/features/week-plan.test.ts`,
  `apps/mobile/src/features/tasks/week-plan-screen.test.tsx`.
