# Agent registry

[PR #527 — Agent registry](https://github.com/coopersully/personal-os/pull/527) is slice 2 of the
[workspace agents plan](../specs/workspace-agents.md#build-order). This checklist tracks the
assignment in Markdown per Cooper’s December 12 decision.

- [x] Reconcile the existing draft with main and check the [slice ledger](../specs/workspace-agents-issues.md).
- [x] Keep five agent definitions, ownership and current host rules in one domain registry.
- [x] Prove equivalent schedule acceptance, minimal permissions and public helper compatibility.
- [x] Run focused tests, type checks, build and formatting checks. Inspect the complete diff.
- [x] Refresh the existing draft on main and verify the published diff and checks.
- [x] Check detection and fallback against the Mail, Finance and texting consumers.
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

## Shared host integration

1. Parse stored rows with `automationHostScheduleSchema` before calling `automationHostOwner`.
   The parser validates the surface and trigger together and removes duplicate grants. The
   classifier alone cannot validate a raw row. A null match must stop dispatch. Never infer
   an owner from a display label, the caller’s broader token or the first enabled agent.
2. For Mail registration use `managedMailHostScopes` in its exported order. Match persisted
   scopes as an exact set in either order. A row with Mail scopes plus `finances:maintain`
   belongs to Finance. Require explicit Mail selection on generic tools and preserve the
   Mail-specific aliases. Check the user, original connection, live grant, state and version
   separately before loading instructions.
3. Reserve the texting fallback for Claude events with only `textingAgentScopes`. An event
   with additional Finance maintenance authority belongs to Finance. The existing saved
   routine exception in `apps/api/src/texting/agent-service.ts` applies to an already configured
   schedule ID. It does not expand the registry rule for new routines.

At `b5f3b46b`, [PR #528 — Shared host](https://github.com/coopersully/personal-os/pull/528)
uses bidirectional JSONB containment in `apps/api/src/agents/workspace-agent-host-service.ts`.
Its [Mail integration test](https://github.com/coopersully/personal-os/blob/b5f3b46b51bbfc87852040fa5780f0d72d458f40/integration/workspace-agent/mail.integration.test.ts#L467-L496)
covers extra grants, reordered replay and connection isolation. This addresses the ordered
lookup risk in the child draft. The parent preserves its existing API and storage code.

## Verification

- The three domain suites for workspace agents, host continuation and compatibility passed
  82/82 with one Vitest worker after adding misleading label and mixed texting grant cases.
  Biome passed on the updated test. The shared host integration test was inspected only.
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

- [x] At `77824aa2`, the [hosted Node build](https://github.com/coopersully/personal-os/actions/runs/48999610738/job/150758292936)
  passed all four build tasks including API and MCP. This supplies the build evidence missing
  after local admission exited 75. All six Node test shards and lint passed on that revision.
- [ ] Full source verification was skipped for the draft. The required gate failed. See
  [current checks](https://github.com/coopersully/personal-os/pull/527/checks).
- [ ] [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575)
  owns acceptance of Markdown task links. The existing Work map validator rejects this link.
