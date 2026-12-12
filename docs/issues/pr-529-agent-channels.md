# Agent channels

[PR #529 — Agent channels](https://github.com/coopersully/personal-os/pull/529) implements [workspace agents](../specs/workspace-agents.md) [slice 4a](../specs/workspace-agents-issues.md). Track this assignment here by request.

- [ ] Preserve author, record links, queue and history contracts. Reject changed payloads on retry.
- [ ] Enforce user, workspace and delivery boundaries and test unauthorized access, concurrent retries and mixed claims.
- [ ] Verify fresh and populated upgrades, migration history, old writers and rollback constraints.
- [ ] Review the integrated diff and run focused tests, lint, types and build.
- [ ] Recheck parent, publish the draft update, inspect checks and record outstanding risks.

Integration order is [PR #528 — Shared host](https://github.com/coopersully/personal-os/pull/528), this change, then [PR #530 — Finance chat](https://github.com/coopersully/personal-os/pull/530). Recheck migration numbering against the actual integration base before merge.
