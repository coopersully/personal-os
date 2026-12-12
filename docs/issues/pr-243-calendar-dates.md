# Calendar source dates

Calendar split from [PR #243 — Today preferences](https://github.com/coopersully/personal-os/pull/243).
Cooper requested Markdown tracking. See the [Calendar contract](../design/pages/calendar.md#provider-calendar-dates).

- [x] Preserve DATE prefixes for Calendar, mobile, widgets and Today. Keep local and timed overlap, DST, exclusive ends and positive-offset iCloud edits.
- [x] Repair only bounded Google drift with raw evidence. Preserve narrow windows, repeating series, record identity and existing migrations.
- [ ] Check failure cases, provider fixtures, daily grouping and PostgreSQL reads. Run affected types, build, lint and publication checks.
- [ ] Verify publication, obtain independent review and complete candidate acceptance before merge. Live providers require separate release evidence.
