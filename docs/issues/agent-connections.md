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
- [ ] Access can be changed later without reconnecting. The API does it; the Agents page still needs
      its controls.
- [x] Every connected app and key comes from one list, and each can be disconnected by itself.
- [x] Reconnecting keeps the same agent and its schedules, unless the person says it is a new one.

## The Agents page

- [ ] Apps wired to the workspaces they can touch, with today's runs, on iPhone, Mac and web.
- [ ] One place for connected apps, private keys, who can see what, and when agents ask.
- [ ] Short connect steps for Claude, Claude Code, Codex, ChatGPT and anything else.

## What agents can do and read

- [ ] A guide of short pages, shared with the app, that agents open one page at a time.
- [ ] The remaining things only a person can do today, except security settings.
- [ ] A smaller everyday tool set with no ability lost.

## Evidence

- Approval: `e2e/expo-account-journeys.spec.ts` connects an app while signed out on phone and desktop,
  lowers two workspaces and checks the issued permissions.
- Access and disconnecting: `apps/api/src/connection-access.integration.test.ts` against PostgreSQL.
- Connections: focused MCP and OAuth suites, including two-session PostgreSQL tests for lost, racing,
  revoked and expired renewals. A real Claude renewal can only be checked in production.
