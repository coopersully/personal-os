# Expo feedback

Source: [PR #494 — Expo feedback](https://github.com/coopersully/personal-os/pull/494), [feedback contract](../design/feedback.md), [Today decisions](../design/pages/today.md) and the December 12 audit. Markdown is the tracker for this assignment.

- [x] Reconcile the draft with main. Keep the current Today glance, ritual and setup flows. The former weekly and morning preference editors are retired.
- [ ] Separate the API prerequisite and unrelated sign-in token and dependency maintenance for independent review.
- [ ] Reject stale interactive transaction edits under lock. Prove a second edit survives a stale note, category or date write.
- [ ] Route Expo notices through the shared helper. Offer a single ten-second Undo only for a complete inverse in the original session, including after leaving the screen.
- [ ] Cover batch restores, review and rule side effects, conflicts, session changes, Sonner outcomes and absence of duplicate inline feedback.
- [ ] Verify formatting, lint, types, focused integration and UI behavior, build feasibility and final diff. Record outstanding checks, dependencies and residual risks.
- [ ] Publish and verify draft links, heads, bases and checks. No merge authority.
