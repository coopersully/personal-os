# Today preferences and Calendar follow-up

Follow-up to [PR #243 — Today preferences](https://github.com/coopersully/personal-os/pull/243).
Cooper requested Markdown tracking for the December 12 reconciliation.

- [x] Compare the [October proposal](https://github.com/coopersully/personal-os/tree/56693b998cb88e90377438b626d11a8487af81a2) with the [December briefing](../design/pages/today.md) and [implementation log](../product/implementation-log.md).
- [x] Leave the briefing to [PR #520 — Web Today briefing](https://github.com/coopersully/personal-os/pull/520). Retire the timeline redesign, old weekly query, optional cards, glass, maps and related packaging. Keep current rituals, recovery and database baseline. Do not restore obsolete owner-only task selection or unconsumed counts.
- [x] Separate Calendar into [PR #569 — Keep all-day events on their calendar dates](https://github.com/coopersully/personal-os/pull/569). Follow its [Calendar checklist](https://github.com/coopersully/personal-os/blob/cooper/calendar-source-dates/docs/issues/pr-243-calendar-dates.md). Preserve Google and iCloud source dates, local 23:59 ends, DST and recurrence. The split tracks PostgreSQL checks for legacy repair, narrow reads and identity.
- [x] Refine the existing PR for desktop preferences. Show the selected pet only when enabled and protect unsaved work before restart. Keep optional reads out of blocking recovery. Check keyboard navigation and feedback.
- [x] Run focused tests and contract checks, review both diffs and cross-link the changes.
- [x] Confirm the existing open [PR #243 — Desktop rail shortcuts](https://github.com/coopersully/personal-os/pull/243) targets main. Its eight changed paths matched the local diff. Hosted CI and analysis were queued at publication. The Calendar split is a separate draft.
- [ ] Before merge obtain independent review and complete candidate verification. No production or native update installation is authorized.

## Verification and residual risk

- [x] The initial focused Vitest run passed 129 tests across settings, recovery, updater and rail. After isolating the native lookup by server and account, all 12 rail tests passed, including retry, wrong owner and a late read after a save. The initial run emitted existing React act and flushSync warnings.
- [x] Isolated Chromium keyboard checks at 1100 and 1440 pixels passed for confirmation, cancellation, focus return and pet routing. The initial harness omitted Tailwind utilities and a tooltip intercepted pointer clicks. With the actual component utilities compiled, a pointer click at 1100 pixels reached the pet route. Native IPC was simulated. This does not establish the installed app's layout or restart behavior.
- [x] TypeScript diagnostics for all five changed TS/TSX files passed with the test setup loaded. Biome passed with 23 existing warnings and two informational findings. Import, icon, frontend theme and token checks passed.
- [ ] Run the full renderer and E2E type checks, web build and Playwright rail journeys when the shared runner admits the candidate. Earlier admission attempts exited 75. Verify narrow layouts and packaged macOS and Windows separately.
- [ ] The repository body validator rejects Markdown task links. Resolve metadata acceptance before merge without weakening the gate.

### December 12 browser and restart follow-up

- [x] Reproduce the hosted pet-link timeout at 1100 and 1440 pixels. Two init scripts snapshotted a disabled pet while returning a ready update. Pass one Playwright fixture option into the native stub and check visibility before opening confirmation.
- [x] In isolated desktop and mobile Chromium with the real rail and bridge, simulated IPC and a fixture account, both widths passed keyboard confirmation, Escape without restart, focus return and pet routing. Playwright discovered all four full-app cases.
- [x] Reproduce two stale confirmations in Desktop App settings. A version change now requires fresh confirmation and a failed status read withdraws the install action. One-worker Vitest passed all 16 updater and 12 rail tests. Biome passed with 22 existing warnings in the E2E spec. Import boundaries and TypeScript diagnostics for all six changed TS/TSX files passed.
- [ ] Recheck hosted browser results. The separate Tasks navigation test timed out twice at 1100 pixels, once reading the API. The spec matches main and the new rail utilities mount only under Tauri. Cause remains unconfirmed. Keep the existing timeout.
- [ ] Metadata acceptance depends on [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).
