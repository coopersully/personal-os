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
- [ ] Run repository, type and build checks through shared admission where required.
- [ ] Publish to the existing PR and inspect hosted checks.

Use existing Finance calculations. Merchant grouping, saved views, desktop column tools
and export column selection remain outside this change. Independent review and complete
verification are required before merge. Hosted metadata may require separate resolution.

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
