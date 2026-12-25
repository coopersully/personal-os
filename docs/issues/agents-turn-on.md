# Turn agents on, and make sure they work

Cooper asked on December 24 why **Turn on** "copies this random message", agreed to one connection for
every agent, approved the mockups, and asked to test everything before building.
Contract: [turning an agent on](../product/automation-hosts.md#turning-an-agent-on).

## What testing the old setup found

- Tasks, Calendar and the coordinator refused a normal connection. They needed one with exactly their
  permissions, and no app asks for the coordinator's.
- The agent had to copy a schedule ID and version into its prompt, and a reconnect or a cadence change
  broke that prompt.
- A run read only what was new in the last hour, so a missed or failed run left a gap.
- Calendar was told to ask in its channel but had no way to post there.
- Mail couldn't write its inbox line until Mail's own setup was finished.
- Claude asks the person to confirm a schedule and to allow tools. Nothing said so.

## Tasks

- [x] One connection hosts every agent; ownership of schedules still works on it
- [x] Save what the person asked for, and hand it to the agent (`get_agent_setup`, `finish_agent_setup`)
- [x] Runs by agent name, with `since` (`start_agent_run`, `finish_agent_run`)
- [x] Agents post to their own channel (`post_agent_message`), at most ten a day, with no push
- [x] Coordinator permissions added only by the signed-in person, and audited
- [x] Cadence: hourly, three times a day or daily, staggered so the coordinator reads the others' results
- [x] Turn-on page, waiting, stuck, first run, several at once, Codex, change how often, turn off
- [x] Tasks, Calendar, Mail and Today setup open that page instead of sharing a message
- [x] Independent review: 2 blockers and 14 smaller findings fixed or documented
- [x] Own automations on the Agents page: [their checklist](own-automations.md)

## Evidence

- Walked through in a browser at iPhone size against a local API, with an MCP client doing what the agent
  does: request, waiting, on, first run. The page moved on by itself at each step.
- All four agents set up, run and reported back on one connection on the fixtures account. Mail wrote its
  first inbox line before Mail setup was finished. Calendar asked in its channel, read the person's yes and
  added the event. The coordinator put its order and reasons on Today.
- `integration/workspace-agent/agent-setup.integration.test.ts` and
  `apps/mobile/src/features/settings/agent-turn-on.test.tsx`.

## What could still fail in production

- Whether the Claude app creates the task from the typed request depends on Claude. The page says off
  until nohmi hears from it.
- A tool left on "Always ask" stalls a scheduled run. The page asks for **Always allow**, and a late run
  shows on Agents.
