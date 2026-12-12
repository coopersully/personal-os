# Mac checklist

[PR #499 — Mac checklist](https://github.com/coopersully/personal-os/pull/499) targets main. Markdown tracks this assignment by request.

## Acceptance checklist

- [x] Reconcile main and the original widget draft without losing other widget registrations.
- [x] Show one active list with independent switches, count, overflow and cleared state.
- [x] Order actual instants, include reserved work, roll earlier work forward and mark only elapsed task deadlines.
- [x] Refresh at deadlines and planning midnight without dropping existing timeline events.
- [x] Send the correct completion payload per kind. Guard against stale rows, account switches and failed requests.
- [x] Verify snapshot safety, date boundaries, widget declarations and generated intent metadata.
- [ ] Check all sizes and completion with a provisioned host.
- [x] Review the full diff, publish to the existing draft and check CI.
- [ ] Obtain complete repository verification and resolve any remaining review or metadata gates.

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

## Publication evidence

- Published the implementation as `7725b5a5` on the existing draft targeting main. The 12
  changed paths on GitHub matched the reviewed local diff. GitGuardian passed. Classification,
  required CI and CodeQL were queued when checked. A queued job is not a passing check.
- `xcrun swiftc -typecheck -j 1` with the build script's extension sources and macOS 14 target
  passed. Extracting App Intents metadata from the compiler's constant values succeeded.
  Verified the WidgetKit extension point and bundle identifier, one Tasks widget in the
  bundle, all three family declarations, WorkspaceConfiguration and the five completion
  parameters including version. Both extension plists passed `plutil -lint`.
- `xcrun swift-format lint --strict` passed on the two new Swift files.
  `rustfmt --edition 2021 --check apps/desktop/src-tauri/src/coordinator.rs`,
  `bash -n apps/desktop/macos/scripts/build-widgets.sh` and `git diff --check origin/main HEAD` passed.
- Full Tauri integration, `pnpm verify` and signed acceptance remain outstanding.
  Markdown replaces tracker synchronization by request. A tracker-only metadata gate may
  block merge. Keep the draft open until acceptance and required checks are complete.
- [ ] Retry `python3 .codex/scripts/verification-runner.py -- bash apps/desktop/macos/scripts/build-widgets.sh`
  when shared capacity is available. Admission repeatedly exited 75 before the optimized
  extension could link. The successful metadata check used type checking only.
