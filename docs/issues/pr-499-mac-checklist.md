# Mac checklist

[PR #499 — Mac checklist](https://github.com/coopersully/personal-os/pull/499) targets main. Markdown tracks this assignment by request.

## Acceptance checklist

- [x] Reconcile main and the original widget draft without losing other widget registrations.
- [x] Show one active list with independent switches, count, overflow and cleared state.
- [x] Order actual instants, include reserved work, roll earlier work forward and mark only elapsed task deadlines.
- [x] Refresh at deadlines and planning midnight without dropping existing timeline events.
- [x] Send the correct completion payload per kind. Guard against stale rows, account switches and failed requests.
- [ ] Prove snapshot safety, date boundaries and unsigned Mac extension registration with focused tests.
- [ ] Check all sizes and completion with a provisioned host.
- [ ] Review the full diff, publish to the existing draft and check CI.

## Sources and decisions

Follow the [Mac design](../implementation/specs/2026-09-08-macos-desktop-design.md) and
[native bridge](../implementation/plans/2026-09-08-macos-native-bridge.md).
[PR #470 — Today checklist](https://github.com/coopersully/personal-os/pull/470) describes quiet
rollover of reserved work. A reservation is independent of a deadline. The Mac widget stays
snapshot-based and does not add a history surface or change other platforms.

## Evidence and dependencies

- `swift test --package-path apps/desktop/macos -j 1` passed all 177 native tests. Fixtures cover
  offset order, planning midnight, missed deadlines, a short DST day, crowded timelines,
  reservations, both write bodies, stale cache, filtered rows, identity and credential changes,
  timeout, missing confirmation, and a reopened task during cache removal.
- `cargo test --offline -j 1` passed 2/2 snapshot tests in an isolated harness containing
  the coordinator's projection and calendar filter with serde_json 1.0.150.
- A local TypeScript schema probe rejected the old task body and accepted the new task
  revision and reminder timestamp bodies. No external requests or user data were used.
- The installed extension registered as version 0.1.94 in PlugInKit. This does not
  verify discovery of this candidate. Signed testing needs an isolated provisioned host
  with App Group and shared Keychain access. Check overflow, stale presentation, logout,
  successful completion of the last row, and denied writes in all three sizes.
- Counts are bounded by snapshot capacity. WidgetKit may delay delivery. A request may
  commit before a timeout. Refresh from the host before retrying.
