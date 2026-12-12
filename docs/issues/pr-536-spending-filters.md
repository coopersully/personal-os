# Spending filters

[PR #536 — Spending filters](https://github.com/coopersully/personal-os/pull/536) · December 12, 2026

Cooper selected Markdown for this work. Scope comes from the PR, the December 12 audit,
[Finances design](../design/pages/finances.md) and the [Finance experience](../implementation/specs/2026-10-18-finance-experience-design.md).

- [x] Reconcile the original head with main and preserve current drill-down, period defaults and Today changes.
- [x] Expose the same filters through agent discovery, typed client and API. Refresh the dictionary.
- [x] Verify combined lists, uncategorized, notes, flow, inclusive amounts, paging, owner isolation and rejected inputs.
- [x] Make URL filters visible, persistent and clearable without losing unrelated state.
- [x] Validate phone amounts and selection limits, removable chips and filtered CSV pagination.
- [x] Rank unsorted groups by existing net cents before preview. Keep six visible, preserve drill-down and period menu.
- [x] Review the integrated diff and record focused checks.
- [x] Run repository checks and request shared admission for type checks and builds.
- [x] Publish the original fast-forward update and inspect [hosted CI on `b01ace59`](https://github.com/coopersully/personal-os/actions/runs/48999504857).
  Type checking, builds, lint and all 12 browser shards passed on that revision.
- [ ] Require passing source checks and coverage on the latest revision. Node quality was
  skipped when shard 5 failed on the previous revision.
- [ ] Resolve the Markdown-only Work map dependency through [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).
  The unchanged body fails `.codex/scripts/check-pr-body.sh` (exit 1).

Use existing Finance calculations. Merchant grouping, saved views, desktop column tools
and export column selection remain outside this change. Independent review and complete
verification are required before merge. Hosted status is available on the linked PR.

## Decisions and evidence

- Invalid phone text retains the last valid range. Commas group thousands, a leading decimal
  is valid and up to 50 IDs per list are allowed. Uncategorized is independent of the cap.
- Sort a copy of the existing groups by net cents. Keep original IDs and tie order. Preserve
  exact Spending detail and the existing 5,000-row CSV cap.
- Single-worker Vitest runs with a 30-second test timeout passed 5 selected backend tests
  (172 skipped), 12 UI tests (362 skipped) and 4 follow-up tests (127 skipped). The last
  run repeats the PostgreSQL and two web cases after refinements and adds HTTP serialization.
  The combined 18 distinct tests include MCP schema parity, generated dictionary, owner
  isolation, signed amounts, whitespace notes, two-page filters and CSV, list caps,
  malformed amounts, reversed ranges, deep-link reset and unsorted group disclosure.
- Changed-file Biome passed on 18 TypeScript files. Import boundaries, icons, frontend theme
  and Git whitespace checks passed. Native device behavior and complete coverage remain unverified.

`pnpm check:repo` passed (exit 0). The original agent field parity failure now passes
locally. Real device behavior, provider data and the full hosted suite are separate checks.
Deploy the API with the clients because older servers may ignore new query fields.

## December 12 follow-up

[Node tests 5/6](https://github.com/coopersully/personal-os/actions/runs/48999504857/job/150728930687)
reported 1,697 passing tests, 74 skipped and four failed suites. Agent Access, managed Mail
and Texting timed out in PostgreSQL setup. Agent Access then tried to close an uninitialized
client. Budget room ran all 27 tests before teardown timed out. All four files were unchanged
and passed on [main at `409f1dad`](https://github.com/coopersully/personal-os/actions/runs/48904031394/job/150412212751).
The evidence points to fixture lifecycle timing. It does not identify a specific runner cause.
No Spending assertion failed. The shared hooks and neighboring features are unchanged.

- [x] Reproduce the iPhone bucket detail returning to “All categories” and use the effective
  grouping for that label. Verify stable ties, zero and negative groups, excluded spending,
  hidden group identity and the original filter scope. The filtered total stays at $19.50
  while the five visible groups sum to $26.00.
- [x] The new regression failed before the label fix and passed afterward. Focused Vitest
  (`--maxWorkers=1 --testTimeout=30000`) passed all eight selected cases in 101.98 seconds
  (162 skipped). Six mobile Spending cases and the PostgreSQL transaction filter and
  budget-room lifecycle checks passed. Biome passed both changed TSX files and
  `git diff --check` passed. The other three unrelated setup failures were not rerun.
