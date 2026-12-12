# Shared workspace host

[PR #528 — Shared host](https://github.com/coopersully/personal-os/pull/528) implements
[slice 3](../specs/workspace-agents.md#build-order) and the
[Mail parity requirement](../specs/workspace-agents-issues.md). Markdown tracks this work by
request. The issue-only Work map gate may block merge.

- [x] Reconcile main and [PR #527 — Agent registry](https://github.com/coopersully/personal-os/pull/527).
  Preserve the slice ledger and isolate the delta once the parent catches up to main.
- [ ] Verify shared lifecycle, connection binding, run retirement, owner cancellation, audit names,
  label compatibility, channel behavior and scope order against persisted Mail state.
- [ ] Add generic registration and instruction tools with explicit Mail selection, identical
  permissions and legacy aliases. Preserve installed prompts and refresh discovery docs.
- [ ] Exercise invalid input, missing grants, cross-connection isolation and replay.
- [ ] Review the combined diff and run focused tests, lint, type checks and affected builds.
- [ ] Recheck parent, publish the draft in place and verify remote state and checks.
- [ ] Before merge, obtain independent review, metadata acceptance and full verification.

[PR #529 — Agent channels](https://github.com/coopersully/personal-os/pull/529) depends on this
interface. [PR #531 — Coordinator registration](https://github.com/coopersully/personal-os/pull/531)
must extend the same names with its own authorization. Registry, channel and coordinator changes
remain downstream or upstream as applicable.
