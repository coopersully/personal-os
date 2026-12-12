# Calendar source dates

Calendar split from [PR #243 — Today preferences](https://github.com/coopersully/personal-os/pull/243).
Cooper requested Markdown tracking. See the [Calendar contract](../design/pages/calendar.md#provider-calendar-dates).

- [x] Preserve DATE prefixes for Calendar, mobile, widgets and Today. Keep local and timed overlap, DST, exclusive ends and positive-offset iCloud edits.
- [x] Repair only bounded Google drift with raw evidence. Preserve narrow windows, repeating series, record identity and existing migrations.
- [x] Check failure cases, provider fixtures, daily grouping, lint and changed-file diagnostics.
- [x] Verify [PR #569 — Keep all-day events on their calendar dates](https://github.com/coopersully/personal-os/pull/569) as a draft targeting main. The published 17-file diff matched the local branch. Only the secret scan had completed at the first check. Hosted classification and analysis were queued.
- [ ] Obtain independent review and complete candidate acceptance before merge. Live providers require separate release evidence.

## Evidence

- [x] Focused Vitest evidence through 49e0d4fe covers 156 tests with one worker. The first run passed 155 and exposed a missing Google page time zone. All 53 Google tests passed on rerun after the fallback fix. The other six suites cover domain dates, iCloud, raw repair, daily brief and both Calendar Today suites.
- [x] Biome checked 15 files with two pre-existing test warnings. Import boundaries, Git whitespace checks and TypeScript diagnostics for the 15 changed TS files passed.
- [ ] PostgreSQL, complete package type checks and the API build await shared verifier admission (exit 75). The body validator requires a tracker task and rejects the authorized Markdown link. This blocks metadata acceptance.
