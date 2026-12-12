# 06: Today setup and the daily morning notification

[PR #519 — Morning alerts](https://github.com/coopersully/personal-os/pull/519) targets main after
[PR #515 — iPhone briefing](https://github.com/coopersully/personal-os/pull/515).
This file tracks the work under Cooper’s Markdown exception.
Sources are [Today decisions 8 and 17 and setup](../../design/pages/today.md),
[product contract](../../product/master-design.md) and
[delivery boundary](../../engineering/external-boundary-reliability.md).

- [x] Reconcile main, shared glance, ritual IDs and templates, migration and upgrade fixture.
- [x] Defer setup choices until the last answer and protect existing preferences.
- [x] Restore confirmed settings after offline bursts and test partial success.
- [x] Enforce elapsed grace across DST at discovery and submission. Exercise retries,
      suppression, quiet hours, duplicate passes, lease loss and mixed push traffic.
- [x] Check mounted setup, accessibility, delivery routing and agent permissions.
- [x] Run lint, types and builds, review final changes and update the existing PR.
- [x] Verify fresh migrations and the upgrade from 0186.
- [x] Verify missing and repeated times with competing dispatchers and a stub transport.
- [ ] Resolve the PR metadata dependency through [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).
- [ ] Before merge, recheck migration order against live main, review and full verification.
- [ ] Before release, verify real device presentation and routing separately from APNs acceptance.

## Scope

- **Morning notification.** One notification every day, quiet days included, through the existing
  iPhone push outbox, at the person's morning time in their planning time zone. The default is 7:30;
  no wake-time field exists to prefill it from. The text is the verdict plus counts. A stale glance
  says "Last checked 6:10", and an unreadable one says nohmi couldn't check the day. It sends at most
  once per local date.
- **Settings.** The briefing time is its own setting, `morning_minute`, separate from the Mail digest
  hour. iPhone Settings has a switch and a time picker. Picker changes save one at a time in order;
  pending edits overlay the confirmed account value. Failed edits disappear even offline.
- **Setup.** A tap-only setup card on the real briefing: Here's your day → the 7:30 briefing → the
  morning check-in → the evening check-in → You're set up. Before the final tap, choices stay local.
  Leaving
  preserves the existing settings (7:30 and check-ins off for a new account). The last tap
  saves the briefing and then the two check-ins. These are separate writes. If a later one
  fails, earlier saves stand and the failed question can be answered again. Progress is saved per
  account. Each new step moves VoiceOver focus to its
  question, and a step that fails to save gets one Sonner error.
- **Set up.** Setup is offered, and the briefing sent, only after any one workspace is set up: Mail,
  a provider calendar or a Finances account is connected, or Tasks/Reminders holds at least one
  record (`TodaySetup.workspaceSetUp`; null when it could not be checked, treated as not yet). The
  glance verdict cannot be the signal because Tasks is always readable.
- **Delivery when a read fails.** The push outbox reads Today at submission, under the delivery's
  60-second submission lease:
  - The set-up check comes first. If it fails or times out, unknown means "not yet", never "set
    up": nothing is sent, even to an account that is set up. The delivery goes back to `pending`
    (`setup_unknown`) and retries a minute later, at most three attempts, then is suppressed with the
    same code. It never retries past the three-hour cutoff.
  - "nohmi couldn't check your day" is only for a set-up account whose glance failed or timed out.
  - Both reads share one 20-second deadline (`MORNING_BRIEFING_READ_TIMEOUT_MS`), well inside the
    lease. The abort signal goes into both reads: after it fires, no new source read starts, and
    the abandoned result is ignored.
  - Before calling APNs, the delivery row is locked and must still be `submitting` with its lease
    unexpired. A pass that found the lease stale has already recorded it as `uncertain`, so this
    pass sends nothing. A lease that ran out with nothing sent goes back to `pending`
    (`lease_expired`), or `failed` after three attempts. While the row is locked, a stale-lease
    sweep waits for the outcome instead of overwriting it. Lock order is session, device, then
    delivery.
  - Today is read once per briefing event in a dispatch pass and shared by every device it goes to.
    Finance and Mail deliveries never read the event or Today.
- **iPhone only for now.** Setup and the briefing setting are hidden on the web: the web time field
  is typed and setup is tap-only. Web setup is a follow-up below.

## Acceptance

- Time zone and DST handling.
- A quiet day says "You're clear".
- Nothing is sent when the briefing is off, notifications are off, there is no device, or no
  workspace is set up.
- One send per local date. Failed or uncertain sends are recorded without replay.
- Nothing is sent more than three hours after the morning time, at discovery or delivery.
- A failed morning discovery never blocks Finance discovery or dispatch, and one account's failure
  never stalls the others.
- Saving the briefing never moves the Mail digest hour.

## Rollout (decided)

On deploy, accounts with Finance or Mail push on start receiving the briefing before they see setup;
Cooper chose to merge with this. The quiet-hours rule `MORNING_BRIEFING_QUIET_HOURS` stays
`"exempt"`, so the briefing sends at its chosen time.

## Integration order

Drizzle generated snapshot 0019 after 0186_ritual_generalization. Migration
0187_today_morning_briefing keeps the backfill for non-default morning hours.
The upgrade test starts at 0186 on main at `409f1dad`. Apply the database change before
starting the new API, then release the app. Other open branches also propose 0187. Recheck the
journal, timestamps and snapshot chain immediately before integration. If another migration
lands first, reconcile against that predecessor with the integration owner, preserve applied
history and rerun both migration paths. Do not apply competing chains to the same database.

## Verification

### December 12 clock changes and duplicate delivery

- The Nuuk clock skips from 22:59 to midnight on March 27, 2027. Both the domain test
  and an outbox retry moved to 23:30 reproduced an exception before the fix. A date with
  no valid minute remaining now has no briefing due. A pending retry is suppressed and
  never carried into the next date. The next day's normal schedule still applies.
- Lord Howe's half-hour jump starts the grace window at 02:30 for a skipped 02:15.
  In New York, two independent runtimes competed at both occurrences of 01:30. One
  retryable attempt and one accepted attempt shared one event and delivery ID.
  A later pass made no further submission. All provider responses were synthetic.
- Single-worker Vitest passed 130 tests across five files. The briefing integration
  suite passed 35, the push runtime 5, Today setup 17, rituals 58 and time utilities 15.
  Biome and focused TypeScript diagnostics passed for all five changed TypeScript files.
  Normal and domain import checks and the local Work map check passed. Hosted PR
  metadata remains a separate gate. No real notifications or builds ran in this pass.

### Initial publication

- The three original audit probes passed on replay after failing before the fixes. They
  covered leaving setup after the morning answer, three failed offline picker writes and
  the repeated-hour cutoff. Permanent tests also cover a partially successful burst.
- Single-worker Vitest passed 300 tests in 19 suites across the domain, API, API client
  and mounted mobile components. The eligibility refinement then passed 49 tests across
  four overlapping suites, including a disconnected and unfinished Finance account.
- Single-worker PostgreSQL 17.5 Testcontainers passed 54 tests across three suites.
  Morning briefing passed 33, existing Finance and Mail delivery passed 20 and the upgrade
  from 0186 passed one. Fresh migrations ran before both delivery suites. Dashboard hours
  8, 6 and 23 remained unchanged with corresponding briefing minutes 450, 360 and 1380.
  All push submissions used a fake transport.
- Biome checked 47 changed TypeScript files. Normal and domain import checks, frontend
  theme, icons and provider network contracts passed. The exact PR Work map passed
  `.codex/scripts/check-pr-body.sh` with the original task reference retained. This does
  not verify tracker state.
- On published candidate `9169af1c`, the shared verifier passed `pnpm lint` and
  `pnpm --filter @personal-os/<package> typecheck` for domain, database, api-client,
  api and mobile. It passed `pnpm --filter @personal-os/api build` and
  `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm --filter @personal-os/mobile build --max-workers 1`
  (iOS and web exports). The focused app integration run with `-t 'composes Today setup'`
  passed one test, with 71 unrelated cases filtered out.
- Published in place to the open PR linked above. GitHub showed all 52 expected files.
  Hosted checks were queued at publication. Recheck the latest head before merge.
  Full `pnpm verify`, native compilation, simulator and device acceptance remain unverified.

## What could still fail in production

- **Pool pressure from abandoned reads.** The deadline stops waiting and stops new source reads,
  including the next Tasks and Reminders page, but the workspace services take no abort signal. A
  query already in flight keeps its PostgreSQL pool connection until it finishes, and a slow
  provider-backed read (Mail setup context, Finance glance) keeps running. One abandoned glance is
  several concurrent queries (Tasks, Reminders, Calendar, Mail, Finances and the agent directory),
  so a pass that claims 25 briefings can hold a multiple of 25 connections, not 25. Abandoned reads
  are not awaited, so they can still be running when the next pass starts and add to its reads.
- **Latency.** Finance and Mail have a separate page ahead of briefings. The dispatcher
  stops starting new briefing reads after 20 seconds in that page. A slow in-flight query,
  row lock or transport can still delay the next pass. Watch `today_briefing_read_timed_out`
  and pending delivery ages. Stale leases with uncertain submission are never replayed.
- **Real APNs.** Tests use a stub transport; acceptance by APNs is not proof that a banner
  appeared.

## Follow-ups

- Web setup and the web briefing setting (hidden on the web until then).
- Agents changing the briefing time through MCP.
- An opt-in for titles in the notification.
- The "skip the order question if another workspace already asked it" check
  (`orderQuestionAskedElsewhere`) has nothing to read yet.
- Real widget instructions on the setup finish screen.
