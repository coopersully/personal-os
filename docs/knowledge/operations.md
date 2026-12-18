# Operations and ways of working

How nohmi is built, shipped and run, as agreed in December 2026. Repository policy in `AGENTS.md`
and `docs/engineering/` wins where this page is less precise.

## Where things live

| What | Where |
| --- | --- |
| Code | `coopersully/personal-os` (public pnpm/Turbo monorepo: api, mcp, mobile, web, desktop) |
| Product decisions | This knowledge base, `docs/product/`, `docs/specs/`, `docs/design/` |
| Work tracking | Markdown checklists in `docs/issues/` and `docs/engineering/issues/` |
| Company wiki | Notion "Projects / nohmi" (one hub; no task lists or status there) |
| Production | One Mac Mini since 2026-09-09 (app, API and MCP endpoints) |
| Dev machine | Cooper's MacBook Pro, `~/Projects/personal-os`, one git worktree per thread |

## Merge authority and approvals

- Dec 7: Cooper granted the agent admin on the repository. "Merge what you can."
- Dec 9: merge any finished, clean PR automatically.
- Dec 10: "You have full authentication to merge PRs yourself from now on."
- Dec 14 to 15: never wait on Cooper for consolidation or Expo conversion PRs.
- Dec 17: "Do not ask for my approval again. Do not need me again. Get everything done." Run many
  workstreams in parallel and merge them.
- Dec 17 (evening): "Everything is okay. Everything can merge." All holds lifted, including the
  earlier Calendar hold (Dec 6 to Dec 9) and Tasks hold (Dec 6 to Dec 17). Surface only what
  truly needs him.
- Dec 17: before asking keep or drop on any stale branch, first check and report whether it holds
  useful work.
- Repository rules still apply: squash merges only, "CI required" must pass, all review threads
  resolved, no bypass.

## Tracking

- Linear workspace `nohmi` (team NOH) hit the free-plan issue limit on Dec 8. Since Dec 9, issue
  notes go in a Markdown file in the PR and the PR merges without new Linear issues. Linear is
  optional (PR 575).
- Specs live in `docs/specs/`, one file per feature, reviewed as a PR.

## Running work

- Dec 4: dev threads run locally through Remote Control on the MacBook Pro, in worktrees off the
  latest `personal-os`, so they get the terminal, CLI tools and environment variables.
- Dec 10: full test suites, builds and anything over about 10 minutes run on the MacBook. If it
  can't be reached within 2 minutes, run in the cloud and say so.
- The coordinator chat runs only in the cloud; it can be opened in the Mac desktop app.
- Workspace questions always go to that workspace's thread (Dec 5).
- Give honest, short ETAs; agentic work is usually faster than first estimates (Dec 14 and 16).

## CI

- PR jobs fit a 5-minute budget since PRs 579, 586 and 588 (Dec 15): merge lane, 8 balanced Node
  shards, CodeQL for Swift and Rust only on main and weekly. Wall-clock time is mostly GitHub's
  runner queue. GitHub Pro would double concurrency for $4 a month (Cooper's call, not taken).
  A self-hosted Mac Mini runner was rejected: fork PRs on a public repo could run code on the
  production host.
- Coverage floors: 95% statements, functions and lines; 94% branches. Cooper (Dec 15): keep the
  minimum high and write tests to close gaps.
- Browser acceptance runs on main for changes whose CI scope includes it. Focused web feature
  changes merged to main skip it; the daily full run covers both browser matrices later. See
  [delivery verification](../engineering/delivery-verification.md#main-and-background-checks).
  A PR runs it only with the `ci:full` label and a push after labeling.
- Mark a PR ready before pushing, or the push runs as draft (fast lane only).
- For failed source CI, rerun the whole source workflow or push a real catch-up commit; do not
  rerun only the failed source jobs. For a failed metadata gate that cleared on the same commit,
  rerun it with `gh run rerun <metadata-run-id> --failed`. Never an empty commit.
- Deploys ship only the newest main commit with green push CI (about 45 minutes after a merge).
- Lessons from the Dec 18 red-main chain are in
  [docs/issues/dependabot-december-batch.md](../issues/dependabot-december-batch.md) and the CI
  issue files.

## Apple

- One developer team; App IDs for the iPhone app, its widgets and the Mac app. App Group
  `group.app.personal-os.mobile`. iPhone signing is automatic.
- Claude's built-in browser holds Cooper's Apple Developer session; he signs in himself if it
  expires. Never type his password, even from a password manager (Dec 8).
- Still needed: an App ID for the intents extension before any device or TestFlight build with it;
  registering Cooper's iPhone for device builds.

## Production health

- A daily read-only check runs at 7:43 AM ET through the nohmi MCP and reports only changes.
- Repairs to production data are backed up first and verified, with rollback if they fail (Dec 14).
- Mac Mini storage (Dec 10 advice): add an external Thunderbolt NVMe for files and images, keep the
  internal SSD for the OS and database, and back up to a local drive plus off-site.
