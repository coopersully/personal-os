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
  hour. iPhone Settings has a switch and a time picker.
- **Setup.** A tap-only setup card on the real briefing: Here's your day → the 7:30 briefing → the
  morning check-in → the evening check-in → You're set up. If abandoned, the briefing stays at 7:30
  and rituals stay off. Progress is saved per account.

## Acceptance

- Time zone and DST handling.
- A quiet day says "You're clear".
- Nothing is sent when the briefing is off, notifications are off, there is no device, or no
  workspace is set up.
- One send per local date. Failed or uncertain sends are recorded without replay.
- Saving the briefing never moves the Mail digest hour.

## Rollout (decided)

On deploy, accounts with Finance or Mail push on start receiving the briefing before they see setup;
Cooper chose to merge with this. The quiet-hours rule `MORNING_BRIEFING_QUIET_HOURS` stays
`"exempt"`, so the briefing sends at its chosen time.

## Verification

- Database integration tests with Docker passed: today-morning-briefing (14), native-push-service
  (20), today-dashboard routes (4) and texting-agent-notices (11).
- Unit tests passed in domain, api, api-client and mobile, including 12 setup tests and the
  quiet-hours rule.
- `tsc`, biome and the contract scripts pass.
- Not run: real APNs delivery (tests use a stub), a native build, the simulator and a device.

## Follow-ups

- Web setup and the web briefing setting.
- Agents changing the briefing time through MCP.
- An opt-in for titles in the notification.
- The "skip the order question if another workspace already asked it" check
  (`orderQuestionAskedElsewhere`) has nothing to read yet.
- Real widget instructions on the setup finish screen.
