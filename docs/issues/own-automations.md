# Make your own automations

Cooper asked on December 24 that the Agents page also "show and let you create other automations", and
approved the mockups. Contract:
[the person's own automations](../product/automation-hosts.md#the-persons-own-automations).

## Tasks

- [x] Store automations and their runs apart from nohmi's own agents (migration 0281)
- [x] API and seven MCP tools, on the one shared connection
- [x] A day of the month as a schedule, in the person's time zone
- [x] Runs read from the last finished one, and further back for monthly ones
- [x] Make one: words, three ideas, schedule, access, then Claude or Codex
- [x] One automation: waiting, stuck, first run, late, changed, paused, deleted
- [x] Their words fill in the schedule and read-only access
- [x] Independent review: 14 findings fixed
- [ ] Shipped to production and tried there

## What the review changed

- A deleted scheduled task had no way back. Now there is **Set up again**.
- Each app does only its own setups, and finds a renamed task, so nothing is scheduled twice.
- A weekly run after an extra one would have skipped days of "this week". It now covers the whole period.
- New words rewrite the steps on the next run. Before, the old steps kept running.
- A missing permission is named instead of looking like a late run, and such a connection can't take an
  automation over, change its steps or read what it found.
- Saving after the agent changed something keeps both changes.

## Evidence

- Made one start to finish in a browser at iPhone size against a local API, with an MCP client doing the
  agent's part. This found one bug, now fixed and tested: the page of a new automation jumped back to
  Agents, because the list was still the one from before.
- `integration/workspace-agent/custom-automations.integration.test.ts` and
  `apps/mobile/src/features/settings/automation.test.tsx`.

## What could still fail in production

- Changing the times back while the app was asked to move them still waits for the app to answer.
- Everything listed in [turning agents on](agents-turn-on.md#what-could-still-fail-in-production).
- Access is an instruction to the agent. The connection's own permissions are the hard limit.
- Steps in other apps need that app's connector in Claude or Codex, which nohmi can't see.
