# Keep Mail and Calendar working under Google's AI agent rule

Outcome: nohmi can stop agents reading Google mail and events at once, without breaking Mail or Calendar for
the person.

From February 1, 2027, Google's [Workspace AI Tools Addendum](https://workspace.google.com/terms/ai-tools/)
requires tools that retrieve user data for an AI model to use Google's own MCP servers. nohmi syncs Gmail and
Calendar over the ordinary APIs, and agents read that copy. The terms do not mention personal Gmail accounts,
and Google has not said whether they are covered.

## Done

- [x] `GOOGLE_AGENT_ACCESS_WITHHELD`, off by default, closes Mail, Calendar and Activity to agents on accounts
      where Google supplies Mail or Calendar.
- [x] Agents are told why, and that reconnecting won't help.

## Decisions

- It closes the whole workspace, not only Google's rows. Every agent read already checks a scope; filtering by
  provider would touch dozens of queries, and one missed query would leak.
- It is a server setting, not a person's setting, because the terms bind whoever runs the Google client.

## Remaining

- [ ] Ask Google whether personal accounts are covered, and whether nohmi may relay agent requests to Google's
      MCP servers. Cooper reviews the question before it is sent.
- [ ] Decide by February 1, 2027 whether to turn the switch on.
- [ ] If the relay is allowed, serve agents Google mail and events live through Google's MCP servers.

## Evidence

- `apps/api/src/auth/google-agent-access.integration.test.ts`: agents, scheduled agents, other providers and the
  person, with the switch on and off.
