# Expo feedback

Source: [PR #494 — Expo feedback](https://github.com/coopersully/personal-os/pull/494), [feedback contract](../design/feedback.md), [Today decisions](../design/pages/today.md) and the December 12 audit. Markdown is the tracker for this assignment.

- [x] Reconcile the draft with main. Keep the current Today glance, ritual and setup flows. The former weekly and morning preference editors are retired.
- [ ] Separate the API prerequisite and unrelated sign-in token and dependency maintenance for independent review.
- [ ] Reject stale interactive transaction edits under lock. Prove a second edit survives a stale note, category or date write.
- [ ] Route Expo notices through the shared helper. Offer a single ten-second Undo only for a complete inverse in the original session, including after leaving the screen.
- [ ] Cover batch restores, review and rule side effects, conflicts, session changes, Sonner outcomes and absence of duplicate inline feedback.
- [ ] Verify formatting, lint, types, focused integration and UI behavior, build feasibility and final diff. Record outstanding checks, dependencies and residual risks.
- [ ] Publish and verify draft links, heads, bases and checks. No merge authority.

## Decisions and evidence

The Finance API must ship first. An interactive PATCH on main ignored the supplied revision
for note and category writes. An isolated method probe reached UPDATE with stale inputs before
the guard. With the guard, stale notes, categories and dates all returned conflicts. The guard
also advances the timestamp for successive edits inside the same millisecond.

A category write can settle a deferred review or remove a merchant rule. The API cannot restore
these effects by writing the former name, so the entire edit gets plain success. Reversible
saves restore notes and manual dates together or restore exactly the edited account preferences.
Leaving a screen keeps the offer. Changing session invalidates it. An unconfirmed result must
never claim a successful reversal.

- Sign-in styling uses the shared pill token. The wordmark and visibility toggle were already
  on main. The token generator check, token typecheck and 17 sign-in and token tests passed.
- Both clients already resolved TanStack Query 5.101.2. Manifest, lockfile and local package
  assertions passed for the aligned range. React and TypeScript convergence remains dependent
  on retiring Vite and validating the other consumers.
- The original draft targets main. Retain draft status until independent review, complete
  verification and metadata gates are resolved. The Markdown task link cannot satisfy the
  repository's Linear-only validator. No policy or gate change is included.
