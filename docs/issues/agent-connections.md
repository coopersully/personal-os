# Agents: how apps connect and what they can touch

Owner: Cooper. Approved December 25, 2026, from the
[mockups](https://claude.ai/artifact/TuTGcuYAsbhMUvyLBVXjx4) and the
[audit and plan](https://claude.ai/artifact/96ZDoRTKNyUMDULyk4D2BZ).

## Connections that stay connected

- [x] The MCP endpoint answers 401 only when the credential is refused. An API outage, rate limit or
      dropped connection answers 503 or 429 with `Retry-After`, so clients keep their login.
- [x] `/oauth/token` refuses with the RFC 6749 body, `invalid_grant` for an ended grant.
- [x] A renewal whose reply is lost can be asked for again until a renewed token is used.
- [ ] After deployment, confirm Claude's existing connection still renews.

## Choosing access

- [x] Connecting while signed out opens sign-in, then returns to the approval.
- [x] The approval offers Off, Read or Change per workspace and shows where it returns to.
- [x] Access can be changed later without reconnecting, on the app's own page.
- [x] Every connected app and key comes from one list, and each can be disconnected by itself.
- [x] Reconnecting keeps the same agent and its schedules, unless the person says it is a new one.

## The Agents page

- [x] Apps wired to the workspaces they can touch, with today's runs, on iPhone, Mac and web.
- [x] One place for connected apps, private keys, who can see what, and when agents ask.
- [x] Short connect steps for Claude, Claude Code, Codex, ChatGPT and anything else.
- [ ] Look at it in a new iPhone build. Copy buttons need one (`expo-clipboard`).

## What agents can do and read

- [x] A guide of short pages, shared with the app, that agents open one page at a time.
- [x] Habits, timers, ritual setup, Today and reminder settings, suggested times, icons and colors, and the
      rest of Mail, for an agent the person directs. Security settings and answering a ritual stay theirs.
- [x] A smaller everyday tool set with no ability lost: 96 listed instead of 340 for an ordinary
  connection, a quarter of the text, and the rest through `find_nohmi_tools`.

## Evidence

- Approval: `e2e/expo-account-journeys.spec.ts` connects an app while signed out on phone and desktop,
  lowers two workspaces and checks the issued permissions.
- Access and disconnecting: `apps/api/src/auth/connection-access.integration.test.ts` against PostgreSQL.
- The Agents page: `agent-pages.test.tsx` and `phone-screens.test.tsx` cover every page; the screens were
  looked at in the web export at phone and desktop sizes, not in an iPhone build.
- What an agent may change: route tests for habits, trackers, appearances, reminders, rituals, Today,
  suggested times and Mail, most against PostgreSQL, plus `apps/mcp/src/tools/habits.test.ts` and
  `personal-settings.test.ts`. `integration/workspace-agent/directed-changes.integration.test.ts` makes the
  changes through MCP against the whole app.
- The short tool list: `apps/mcp/src/tool-listing.test.ts` finds every unlisted tool, and checks that every
  tool named in nohmi's agent instructions is listed.
- Connections: focused MCP and OAuth suites, including two-session PostgreSQL tests for lost, racing,
  revoked and expired renewals. A real Claude renewal can only be checked in production.
