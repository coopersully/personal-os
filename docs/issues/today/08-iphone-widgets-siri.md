# 08 · iPhone briefing

[PR #517 — iPhone briefing](https://github.com/coopersully/personal-os/pull/517) is a draft against main.
This Markdown record tracks the work by request. Sources include
[Today decisions 11–14 and 17–20](../../design/pages/today.md),
[the briefing contract](../../product/master-design.md#62-today-the-daily-operating-surface)
and the [shared payload](02-glance-payload.md).

## Acceptance and work

- [x] Preserve Mail, Calendar, Focus and the ritual Live Activity in one target. Four Today families,
  one shortcut provider, seven branded phrases including three for Today.
- [x] Bind reads, cached responses, writes and rendered controls to the active session generation.
  Exercise switches, withdrawal, return to the same account, unavailable Keychain and expiry.
- [x] Keep locked surfaces private by default, allow title opt-in and require unlock for writes.
- [x] Match the shared Mac decoder, fail closed on unknown verdicts and expire fresh entries.
- [x] Open the correct task, reminder, Mail and Calendar records. Keep checklist work separate.
- [x] Check off tasks and reminders, answer schedule decisions, capture to Tasks, speak a short
  briefing and expose briefing, count and check-in actions. Document manual alarm and CarPlay setup.
- [x] Run focused native, API, routing, mounted settings, formatting and type checks.
- [x] Extract the seven phrase templates, three actions and widget intents in an isolated native build.
- [x] Confirm the updated draft head and inspect hosted checks.
- [ ] Verify a provisioned app and extension on iPhone. Place all four families, switch accounts
  and sign out while offline, exercise title opt-in, complete and answer while unlocked, check
  Start check-in and time the spoken briefing. Confirm the same cases when locked.
- [ ] Obtain full verification and independent review before merge.

## Dependencies and risks

Main includes Mail's session and Today's endpoint. The shared decoder matches commit `73b7cc9f` of
[PR #513 — Mac briefing](https://github.com/coopersully/personal-os/pull/513).
WidgetKit controls redraw timing. Device signing, lock behavior and Siri discovery require native
acceptance. Large and circular families are deferred.

## Decisions and verification

The audit reproduced private speech on unavailable credentials and a failed refresh after an
account switch. The reader now verifies Mail’s Keychain marker and a generation before publishing.
A confirmed lock or failed refresh may reuse an unexpired same-generation cache. Expire
private rows at 15 minutes even if WidgetKit delays a refresh. A dispatched request can still finish
under its original credentials. The server enforces record ownership. No checklist API changes.

- `swift test --package-path apps/desktop/macos --jobs 1 --filter 'TodayGlanceWidgetTests|MailGlanceTests'`
  passed 34/34, including A → B → A, sign-out, failed and successful responses, unknown access,
  expired fallback, stale wording and version-one verdicts.
- `xcodebuild -alltargets -configuration Debug -sdk iphonesimulator -jobs 1 ARCHS=arm64 build`
  passed in a temporary unsigned two-target fixture compiling the repository’s shared, shortcut
  and widget Swift sources. App Intents metadata contained all seven named phrases and both widget
  controls. The fixture warned about manual target order. It excludes Expo generation, signing and
  actual device behavior.
- `node_modules/.bin/vitest run --maxWorkers=1 apps/mobile/src/features/{links,widgets} apps/mobile/src/features/settings/{widgets-mounted,home-mounted,navigation}.test.tsx native-intent.test.ts apps/api/src/today-glance-service.test.ts packages/domain/src/today-glance.test.ts`
  passed 131/131 in 14 files. This includes mounted Settings and Sonner failure behavior.
- `swift format lint --strict` passed for the six authored Swift files. The Mac decoder remains
  byte-identical to the shared source. `node_modules/.bin/biome check` passed on all 18 changed
  JS and TypeScript files after removing an extra blank line.
- `node_modules/.bin/tsc --noEmit -p apps/mobile`, `git diff --cached --check origin/main` and
  `.codex/scripts/check-pr-body.sh` passed. The Work map retains the existing historical reference.

## Publication

The existing draft was fast-forwarded to implementation commit `e6d1ae42` against main
`409f1dad`. GitHub’s 35 changed paths matched the local diff. The updated Work map links this
record. GitGuardian passed on that implementation commit and Actions were queued at inspection.
No review comments required changes. Full Expo build and device acceptance remain open. The
shared heavy verification slot was occupied at handoff. Check the latest draft checks before review.
