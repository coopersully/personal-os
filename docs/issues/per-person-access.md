# Give one person access to Finances only

Cooper wants a friend to test Finances without seeing any other workspace. An owner now picks what an
invitation opens, and the account it creates stays inside that choice in every client and through its
agents. It builds on the F8 access checks in
[product completion](master-plan/06-product-completion.md), which already stored the choice on each
invitation and account but had no way to pick it and no client that respected it.

## What a Finances-only account has

- **Opens on Finances.** Finances, its chat, decisions, automations and setup, and its own account settings.
- **Never shown.** Today, Messages, Tasks, Mail, Calendar, Memory, Goals, Rituals, Friends, Activity,
  Texting, and Mail, Calendar or X connections. An old link to one lands in Finances.
- **Its own agent.** Claude or Codex can connect through MCP. Consent offers Finance permissions only,
  and a request for anything else is reduced to them before approval.
- **Alerts.** Finance push only. Nothing from Mail or Today is recorded or sent.

The API decides. Routes are refused unless listed for the account's workspaces, so a new route is closed
until someone opens it. Clients hide what the API would refuse and do not request it.

## Done

- [x] Choose "Every workspace" or "Finances only" when creating an invitation, on web and iPhone.
  The invitation list marks the limited ones.
- [x] API: allow Finance routes, the person's own account, agents, sessions and devices. Personal
  tokens and OAuth grants cannot exceed the account's workspaces.
- [x] Push: check the account's workspaces when an alert is recorded and again when it is sent.
- [x] Web and Mac: rail, switcher, search, settings, setup, chat and quick capture.
- [x] Expo on iPhone, Mac and web: the same, and a screen outside the account never mounts.
- [x] iPhone Widgets & Siri settings show only the money parts.
- [x] Finance setup skips its "Check Mail" step without Mail.
- [x] Full accounts, and clients or servers that predate this, behave as before.

## Limits

- Access is set by the invitation. There is no screen to change an existing account's workspaces.
- Narrowing an account that already has other workspaces connected stays unsupported, as F8 says.
- Text messages stay off for limited accounts, because one conversation covers every workspace.
- iPhone needs a new build. Until then an installed app shows the other workspaces to a limited
  account, and the API refuses them.
