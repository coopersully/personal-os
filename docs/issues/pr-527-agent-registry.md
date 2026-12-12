# Agent registry

[PR #527 — Agent registry](https://github.com/coopersully/personal-os/pull/527) is slice 2 of the
[workspace agents plan](../specs/workspace-agents.md#build-order). This checklist tracks the
assignment in Markdown per Cooper’s December 12 decision.

- [x] Reconcile the existing draft with main and check the [slice ledger](../specs/workspace-agents-issues.md).
- [x] Keep five agent definitions, ownership and current host rules in one domain registry.
- [x] Prove equivalent schedule acceptance, minimal permissions and public helper compatibility.
- [x] Run focused tests, type checks, build and formatting checks. Inspect the complete diff.
- [x] Refresh the existing draft on main and verify the published diff and checks.
- [ ] Obtain independent review and full verification before merge.

[PR #525 — Workspace agents spec](https://github.com/coopersully/personal-os/pull/525) landed on
main. [PR #528 — Shared host](https://github.com/coopersully/personal-os/pull/528) depends on
this change and owns registration, storage lookup and instruction loading.

## Decisions and acceptance

- Under [the ownership rules](../specs/workspace-agents.md#who-owns-what), each workspace
  and the coordinator has one name and a description of its responsibilities. Tasks,
  Calendar and the coordinator have no active host rule in this slice.
- The domain schedule parser owns valid surface and trigger pairs and normalizes duplicate
  scopes. It calls the registry to classify the resulting scopes. Classification grants no
  authority. Existing API checks still enforce the caller's permissions.
- Preserve Finance's `finances:maintain` inclusion rule even with other grants. Require exactly
  Mail read and write on recurring or scheduled hosts. The separate Claude event reply
  routine needs exactly Texting read, write and execute. Keep the package exports, array
  order and validation error path stable. Reject incomplete or excess grants for exact sets.
- The registry accepts either order for Mail. Registration writes canonical order, but an
  out-of-order stored array could miss the existing ordered database lookup. Verify storage
  and retrieval in the shared host slice. This change leaves persistence and scheduling alone.

## Verification

- The three domain suites for workspace agents, host continuation and compatibility passed
  80/80 with one Vitest worker. They exercise the public exports and real schedule parser.
- Domain type checking, TypeScript emit and `pnpm lint:domain` passed.
- API and MCP type checks and Biome checks on all four changed TypeScript files passed.
- Compared against main at `409f1dad` using 512 subsets of Mail, texting, Finance maintenance,
  Tasks read, Calendar read and Today publish scopes. For each, tested original order, reverse
  order and appended Mail read across three triggers and both surfaces. All 9,216 classifier
  comparisons and all 9,216 parser outcomes matched, including 2,314 accepted schedules and
  6,902 rejected schedules with identical validation issues.
- AC-01 through AC-04 and CS-01, CS-03 and CS-06 apply. Review and full verification are
  pending. No UI, provider, database, host execution or deployment behavior changed or was
  exercised.

## Publication and blockers

- Published the registry and tests at `995a2a69` on the existing draft against main. All five
  GitHub file hashes matched the local candidate. GitGuardian passed on that commit. Required
  CI and analysis were queued at inspection. See [draft checks](https://github.com/coopersully/personal-os/pull/527/checks)
  for the current revision.
- [ ] Retry API and MCP builds through shared verification. Admission exited 75 on both
  bounded attempts because another verifier held the slot. Neither build started.
- [ ] Resolve the metadata policy conflict before merge. Running `bash .codex/scripts/check-pr-body.sh`
  with the published description exited 1 because the Task row requires a concrete issue URL.
  The authorized Markdown link stays in place. No shared gate was changed.
