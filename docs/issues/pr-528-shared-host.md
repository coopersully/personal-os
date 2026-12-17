# Shared workspace host

[PR #528 — Shared host](https://github.com/coopersully/personal-os/pull/528) implements
[slice 3](../specs/workspace-agents.md#build-order) and the
[Mail parity requirement](../specs/workspace-agents-issues.md). Markdown tracks this work by
request. The issue-only Work map gate may block merge.

- [x] Reconcile main and [PR #527 — Agent registry](https://github.com/coopersully/personal-os/pull/527).
  Preserved the slice ledger and verified the isolated nine-file diff against the updated parent.
- [x] Verify shared lifecycle, connection binding, run retirement, owner cancellation, audit names,
  label compatibility, channel behavior and scope order against persisted Mail state.
- [x] Add generic registration and instruction tools with explicit Mail selection, identical
  permissions and legacy aliases. Preserve installed prompts and refresh discovery docs.
- [x] Exercise invalid input, missing grants, cross-connection isolation and replay.
- [x] Review the combined diff and run focused tests, lint, type checks and affected builds.
- [x] Recheck parent, publish the draft in place and verify remote state and checks.
- [ ] Before merge, obtain independent review, metadata acceptance and full verification.

[PR #529 — Agent channels](https://github.com/coopersully/personal-os/pull/529) depends on this
interface. [PR #531 — Coordinator registration](https://github.com/coopersully/personal-os/pull/531)
must extend the same names with its own authorization. Registry, channel and coordinator changes
remain downstream or upstream as applicable.

## Acceptance evidence

The verified source at `db1d18eb` includes main `409f1dad` and registry `77824aa2`.
The [acceptance contract](../engineering/acceptance-contract.md) and
[code standards](../engineering/code-standards.md) on that main revision apply. Comparing with
the combined parent and main tree isolates nine files. No schema migration or UI change.

- `vitest run --maxWorkers=1 --no-file-parallelism --testTimeout=30000` on Mail integration,
  operation cases, workspace agents, automation host continuation and compatibility, and agent
  operation definitions passed 129/129 in six files. The six Mail tests used migrated PostgreSQL 17.5 fixtures. Replaying registration
  after reversing stored scopes returned the same host. An added Finance scope excluded the row.
  The two loaders returned identical results and recorded two loads with one registration.
- Biome checked all seven changed TypeScript files with zero errors and one existing non-null
  assertion warning in the draft fixture. The generated MCP dictionary matched discovery.
- API, MCP and domain type checks and both builds passed on `128749dd`. Integration type
  checking initially caught an untyped result access. After switching to full MCP envelope
  comparison and integrating the updated registry, `tsc --noEmit -p integration/tsconfig.json`,
  `pnpm --dir apps/mcp build` and `pnpm --dir apps/api build` passed. A second standalone
  package type check after the parent update could not acquire the shared slot (exit 75).
- GitHub confirmed the draft, unchanged registry base and all nine expected files after the
  fast-forward push. On the verified source, GitGuardian passed and
  [classification](https://github.com/coopersully/personal-os/actions/runs/48999874563) and
  [required CI](https://github.com/coopersully/personal-os/actions/runs/48999902292) were queued.
  Check the latest head before acceptance.

## Remaining evidence

External scheduler delivery is unverified. Loading instructions records an observation and does
not guarantee the next invocation. The release owner should verify the next observation with a
test connection. Full `pnpm verify`, independent review and protected checks remain merge gates.

## Host isolation follow-up

- [x] Compare the shared factory and persisted routing with the registry at `77824aa2`.
  The factory accepted Mail scopes under the Tasks key. Stored rows with Mail scopes alone
  appeared in setup even for event triggers or incompatible host surfaces.
- [x] Reject configuration mismatches before accessing the database. Use the registration
  schema's surface and trigger pairs in the shared lookup, alongside exact scope matching.
  Existing Mail tool names, grants, prompts and the manual maintenance path stay unchanged.
- [x] Repeat the isolated PostgreSQL lookup. Before the fix, five of six fixture rows appeared
  in Mail setup. Afterward, only recurring Codex and scheduled Claude rows appeared. Event,
  crossed surfaces and extra Finance authority returned no schedule and chat returned 404.
  This probe used temporary tables. Production data was outside the audit.
- [x] Check the source patch against [PR #529 — Agent channels](https://github.com/coopersully/personal-os/pull/529)
  at `a9792d1b` and [PR #531 — Coordinator registration](https://github.com/coopersully/personal-os/pull/531)
  at `e33f3c3b`. Both three-way application checks were clean. Child runtime tests belong to
  those branches.
- [x] Integrate the latest registry tests at `cd8b81f9`. Single-worker Vitest passed 36/36
  across Mail integration (8), operation cases (15) and registry (13). The shared verifier
  was busy. A local provisioning adapter supplied socket-only PostgreSQL 16.15 databases
  instead of Testcontainers 17.5. The normal migrations, API, MCP transport and assertions
  ran unchanged, including text fallback and the original Mail tools.
- [x] TypeScript 5.9.3 reported zero syntactic or semantic diagnostics for both changed
  TypeScript files using the integration configuration. Biome reported only the existing
  draft fixture warning. `git diff --check` passed. Full package checks and the standard
  container run remain part of pre-merge verification.
- [ ] Resolve the [existing Work map failure](https://github.com/coopersully/personal-os/actions/runs/49000746533/job/150716659305)
  through [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).
  No metadata changes in this pass.
