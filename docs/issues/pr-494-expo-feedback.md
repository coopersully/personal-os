# Expo feedback

Source: [PR #494 — Expo feedback](https://github.com/coopersully/personal-os/pull/494), [feedback contract](../design/feedback.md), [Today decisions](../design/pages/today.md) and the December 12 audit. Markdown is the tracker for this assignment.

- [x] Reconcile the draft with main. Keep the current Today glance, ritual and setup flows. The former weekly and morning preference editors are retired.
- [x] Separate the API prerequisite and unrelated sign-in token and dependency maintenance for independent review.
- [x] Reject stale interactive transaction edits under lock. Prove a second edit survives a stale note, category or date write.
- [x] Route Expo notices through the shared helper. Offer a single ten-second Undo only for a complete inverse in the original session, including after leaving the screen.
- [x] Cover batch restores, review and rule side effects, conflicts, session changes, Sonner outcomes and absence of duplicate inline feedback.
- [x] Verify formatting, lint, types, focused integration and UI behavior, build feasibility and final diff. Record outstanding checks, dependencies and residual risks.
- [x] Publish and verify draft links, heads, bases and checks. No merge authority.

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

## Publication

All four drafts target main. GitHub returned the expected head branches and matching changed
file lists. The source checks below apply to the individual drafts, not a combined release.

1. [PR #574 — Protect transaction edits against stale revisions](https://github.com/coopersully/personal-os/pull/574)
   is the prerequisite for [PR #494 — Expo feedback](https://github.com/coopersully/personal-os/pull/494).
   The app must not ship before the API guard.
2. [PR #572 — Shared sign-in radius](https://github.com/coopersully/personal-os/pull/572) and
   [PR #573 — Align Query ranges](https://github.com/coopersully/personal-os/pull/573) are independent.
   Recheck the shared authentication files after integration.

## Verification

- [x] All four diffs passed changed-file Biome, import boundary tests and the import checker,
  and `git diff --check`. Expo retained a pre-existing unused radius import warning. The
  independent sign-in change uses it.
- [x] `node scripts/check-mobile-feedback-contract.mjs` passed. A syntax-tree comparison counted
  718 direct notices or dismissals on main and 718 routed calls across the same 108 production
  files. Reviewed the six files where arguments differed, including two nested setup callbacks.
- [x] Single-worker Vitest selected 31 tests across action-toast, mutations, screens, transactions
  and reviews. All 31 passed, 345 filtered out. The cases cover same-ID feedback, no inline result,
  double taps, leaving details, a new session for the same owner, a refused write, a mismatched
  account receipt, a combined note/date restore and suppressing Undo on a mixed category save.
- [x] Single-worker Vitest ran 17 tests across sign-in and design tokens. All passed. The token
  generator `--check` and token `tsc --noEmit` passed.
- [x] API `tsc --noEmit` and `tsup` passed. The isolated PostgreSQL run of
  `app.integration.test.ts` selected one interactive revision test (passed, 71 filtered).
  After a later save, stale PATCH requests for note, category and date returned 409. A current
  request succeeded with the later category intact.
- [x] Mobile `tsc --noEmit` and the one-worker Expo web export passed. The default export renders
  the compatibility sign-in form. The first UI probe timed out looking for the Expo recovery
  button on that form.
- [x] All 64 tests across browser shell, sign-in, Today live data, ritual settings and
  knowledge authority passed with one worker. The Expo glass package emitted sourcemap warnings.
- [ ] Run the opt-in shell export with `EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL=1` and check
  one pending toast followed by one outcome at phone and desktop widths. The shared verification
  runner repeatedly returned 75 before this extra build could start.
- [ ] Hosted verification was still queued at publication. GitGuardian passed on all four
  source heads. No actionable review comments were present. The exact Work map validator
  rejected the Markdown task row in each body, as expected. Keep the gate intact.
- [ ] Independent review and complete frozen-candidate checks remain required. Confirm the
  ten-second action and editor-to-root toast handoff on a device. No production checks or rollout.
