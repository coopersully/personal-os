# Stop notification and text floods

On Dec 18 2026 (evening, ET) Cooper received about 100 push notifications and repeated texts from
nohmi, on texts that cost money. He ordered production taken down; it was stopped on the Mac Mini
at 8:25 PM ET (containers stopped with restart policy `no`, deploy controller disabled, Postgres
volume kept) and Texting was disconnected. This effort makes a repeat impossible.

## Likely cause (from code; production logs not yet read)

- The Finance push sweep in `apps/api/src/native-push-runtime.ts` pushes for every open
  question, open review case, pending action review and upkeep run changed in the last 24 hours,
  deduped only by a revision. Action reviews used `updated_at` in milliseconds as that revision,
  so any touch of a pending review sent another push. Upkeep runs push on each status, and
  PR 650 (Dec 18) made every scheduled upkeep end `completed_with_questions` and open questions.
- No per-person ceiling existed for native push at all. One test already showed 26 pushes in a
  single pass.
- SMS had 5 per minute and 100 segments per day, enough for dozens of paid texts a day.

## Changes

- [x] Native push: hard per-person ceiling (4 per hour, 12 per rolling day, across devices,
  morning briefing excluded), checked just before the APNs call. Overflow is suppressed with
  `push_budget_exhausted`, never sent later.
- [x] Pending action reviews push once (revision `pending`), not on every row update.
- [x] SMS: one shared ceiling for agent texts and nohmi notices: 5 per minute, 6 per hour, 15 per
  day, 40 segments per day.
- [x] Kill switch documented: `NATIVE_PUSH_ENABLED` / `TEXTING_ENABLED`, plus
  `disconnect_texting` for one person, in `docs/engineering/external-boundary-reliability.md`.
- [ ] Confirm the cause from production data once the Mac Mini is reachable:
  `native_push_events` and `native_push_deliveries` by source type per hour, and `text_messages`
  outbound counts for Dec 18.
- [ ] Keep push budget history in a person-level ledger, so logging out and enrolling again within
  the same hour does not reopen the window (deliveries cascade with the device today).
- [ ] Finance SMS acknowledgements: contain a quota refusal to its row instead of ending the batch.
- [ ] Bring production back only after this merges and Cooper agrees.

## Evidence

- Unit: `apps/api/src/outbound-budget.test.ts`.
- Integration: `apps/api/src/native-push-service.integration.test.ts` (new ceiling test, updated
  discovery test), `apps/api/src/texting-service.integration.test.ts`.
