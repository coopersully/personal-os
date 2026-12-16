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
- [ ] Confirm hosted source verification on the updated drafts. The Work map validator
  rejected the Markdown task row in each body at publication. Keep the gate intact and
  defer the tracking change to [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).
- [ ] Independent review and complete frozen-candidate checks remain required. Confirm the
  ten-second action and editor-to-root toast handoff on a device. No production checks or rollout.

## December 12 follow-up

- [x] Reproduced the finance failure in the test sequence from
  [single coverage](https://github.com/coopersully/personal-os/actions/runs/49001847481/job/150720214650),
  [shard coverage](https://github.com/coopersully/personal-os/actions/runs/49001847481/job/150720214861)
  and [Node shard 3](https://github.com/coopersully/personal-os/actions/runs/49001847492/job/150768264316).
  A skipped Undo left a queued success for the next offline save. Reset that mock between
  cases and check the exact Sonner failure, retained draft and absence of inline result text.
- [x] Reproduced the shared Today failure from
  [Expo Node shard 1](https://github.com/coopersully/personal-os/actions/runs/49001847492/job/150768264399)
  and [Query coverage](https://github.com/coopersully/personal-os/actions/runs/48999622967/job/150712964843).
  The Query draft leaves main's Today code and resolved Query version unchanged.
  Flushing the observer exposed two errors for one failed Mail reread. Match the action's
  failure by account and query error count. Assert one Mail outcome and a retryable Today
  notice for a separate background read that rejects with the same error. Keep the repair
  in the Expo draft only.
- [x] Exercise stale Undo after browser account replacement, explicit same-account login and
  native stored-token replacement or removal. A normal reread preserves the current epoch.
- [ ] Confirm session identity for a silent same-account cookie rotation in another tab.
  The current account response only identifies the user. A server-side session check would
  be needed to guarantee this at write time. Revision checks still protect subsequent edits.
- [x] Single-worker Vitest passed all 275 tests in `action-toast`, `auth/session`,
  `shell/browser-session`, `shell/browser-shell`, `briefing/live-data` and `finances/screens`
  on `ab105acc`. This includes a background failure while Mail sync is still in progress.
  The mobile feedback contract passed.
- [x] [API Node shard 3](https://github.com/coopersully/personal-os/actions/runs/48999655658/job/150730510507)
  had two failures among 1,941 tests. The new revision fixture left work for maintenance
  and consumed a shared registration slot under a fixed clock. The final registration lacked
  a user, consistent with quota exhaustion. The log did not record its HTTP status.
  On `ccb55d6e` the fixture uses its own test client address and deletes its owner on completion.
  The three affected tests passed together, then all 72 tests in `app.integration.test.ts`
  passed in order with one worker against isolated PostgreSQL. A GET confirms the later save
  survives all three stale writes.
- [x] TypeScript syntax and semantic checks passed for the eight changed TypeScript files
  using their project configurations. The shared runner was busy. Package-wide types and
  builds above describe the earlier drafts. No full verification or device run in this pass.
