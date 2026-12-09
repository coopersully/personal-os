# 06: Today setup and the daily morning notification

- **Status:** in review (#519)
- **Pull request:** #519, base #515
- **Decisions:** 8 and the onboarding flow

## Scope

- **Morning notification.** One notification every day, quiet days included, through the existing
  iPhone push outbox, at the person's morning time in their planning time zone. The default is 7:30;
  no wake-time field exists to prefill it from. The text is the verdict plus counts. A stale glance
  says "Last checked 6:10", and an unreadable one says nohmi couldn't check the day. It sends at most
  once per local date.
- **Settings.** The briefing time is its own setting, `morning_minute`, separate from the Mail digest
  hour. iPhone Settings has a switch and a time picker. Picker changes save one at a time in order;
  an older response never overwrites a newer value.
- **Setup.** A tap-only setup card on the real briefing: Here's your day → the 7:30 briefing → the
  morning check-in → the evening check-in → You're set up. If abandoned, the briefing stays at 7:30
  and rituals stay off. Progress is saved per account. Each new step moves VoiceOver focus to its
  question, and a step that fails to save gets one Sonner error.
- **Set up.** Setup is offered, and the briefing sent, only after any one workspace is set up: Mail,
  a provider calendar or a Finances account is connected, or Tasks/Reminders holds at least one
  record (`TodaySetup.workspaceSetUp`; null when it could not be checked, treated as not yet). The
  glance verdict cannot be the signal because Tasks is always readable.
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

## Migration renumbering (pending)

The migration is unreleased and is regenerated on top of `main` once the base chain (#502, #505,
#515) and the Mail stack have landed. Until then it stays `0179` and is edited in place. When told:

1. Merge current `main` into the branch; take `main`'s `_journal.json` and snapshots as they are.
2. Delete `0179_today_morning_briefing.sql`, its journal entry and `meta/0011_snapshot.json`.
3. Regenerate with Drizzle so the SQL gets the next tag and `idx`, and its snapshot chains to
   `main`'s latest snapshot (`prevId` is that snapshot's `id`).
4. Make sure the new entry's `when` is later than `main`'s latest `when`. The migrator skips a
   migration whose `when` is older than the last applied one.
5. Reapply the hand edits: the backfill comment and `UPDATE ... WHERE "morning_hour" <> 8`.
6. Update the `schema.ts` comment on `morningMinute` ("migration 0179 copied ...") to the new
   number, then run the migration integration tests.

## Verification

- Database integration tests with Docker passed: today-morning-briefing (20, including the real
  glance and setup signal, the delivery cutoff, spring-forward and fall-back times, isolated
  discovery failures and agent refusal) and native-push-service (20).
- Unit tests passed in domain, api, api-client and mobile, including 19 setup tests (ordered
  autosave, web hiding, step failures, focus) and the setup signal.
- `tsc`, biome and the contract scripts pass.
- Not run: real APNs delivery (tests use a stub), a native build, the simulator and a device.

## Follow-ups

- Web setup and the web briefing setting (hidden on the web until then).
- Agents changing the briefing time through MCP.
- An opt-in for titles in the notification.
- The "skip the order question if another workspace already asked it" check
  (`orderQuestionAskedElsewhere`) has nothing to read yet.
- Real widget instructions on the setup finish screen.
