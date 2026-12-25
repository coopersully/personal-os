# Keep the Calendar and Tasks agents from asking too often

Outcome: a scheduled agent never asks about the same clash twice, never asks about a person's own
check-ins, and never piles up more old-task questions than a person can clear in one sitting.

The first two scheduled runs on December 25, 2026 showed both gaps. Calendar grouped one clash as
three items in the morning and as two at noon, so nohmi saw a new clash and asked again. Tasks asked
about five old tasks in each run while the first five were still waiting, leaving ten. That evening
Calendar repeated no pair, but six of its seven new questions were about a check-in, a daily log or a
reminder that overlapped something else.

## Done

- [x] The Calendar instructions raise each clash as exactly two items.
- [x] The Tasks instructions keep at most five stale-task questions waiting, counting the ones already
      there. To-dos found in Mail are not limited. The tool that counts them is in the agents' everyday
      tool list.
- [x] The Calendar instructions leave out reminders and the person's own repeating prompts.

## Decisions

- Both limits are in the agents' instructions. nohmi still recognises a repeat by its exact set of items,
  and the API still accepts more than five stale questions.

## Remaining

- [ ] After deployment: a Calendar run raises no clash that includes a check-in, daily log or reminder,
      and still raises one between two real plans.
- [ ] After deployment: a Tasks run with five or more waiting adds none, and a Calendar run asks about no
      clash it already raised.

## Evidence

- `apps/api/src/calendar-agent-instructions.test.ts` and `apps/api/src/tasks-agent-instructions.test.ts`.
