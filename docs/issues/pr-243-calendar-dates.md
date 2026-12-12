# Calendar source dates

Calendar split from [PR #243 — Today preferences](https://github.com/coopersully/personal-os/pull/243).
Cooper requested Markdown tracking. See the [Calendar contract](../design/pages/calendar.md#provider-calendar-dates).

- [x] Preserve DATE prefixes for Calendar, mobile, widgets and Today. Keep local and timed overlap, DST, exclusive ends and positive-offset iCloud edits.
- [x] Repair only bounded Google drift with raw evidence. Preserve narrow windows, repeating series, record identity and existing migrations.
- [ ] Check failure cases, provider fixtures, daily grouping and PostgreSQL reads. Run affected types, build, lint and publication checks.
- [ ] Verify publication, obtain independent review and complete candidate acceptance before merge. Live providers require separate release evidence.

## Evidence

- [x] On 49e0d4fe, focused Vitest evidence covers 156 tests with one worker. The first run passed 155 and exposed a missing Google page time zone. All 53 Google tests passed on rerun after the fallback fix. The other six suites cover domain dates, iCloud, raw repair, daily brief and both Calendar Today suites.
- [x] Biome checked 15 files with two pre-existing test warnings. Import boundaries and Git whitespace checks passed.
- [ ] PostgreSQL, affected type checks and the API build await shared verifier admission (exit 75). The body validator requires a tracker task and rejects the authorized Markdown link. This blocks metadata acceptance.
