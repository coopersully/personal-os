# Mobile workspace bar

[PR #553 — Mobile bar](https://github.com/coopersully/personal-os/pull/553) targets main.
Cooper requested page-backed icons on December 10 and Markdown tracking on December 12.
See [mobile design](../../design/mobile-frontend.md) and [Today](../../design/pages/today.md).
The December 12 audit found duplicate iPhone Mail navigation, missing narrow browser clearance
and missing iPhone page motion. The future “Ask anything” field is outside navigation scope.

## Acceptance checklist

- [x] Reconcile main and retain the shared fade, filled selection, accessible labels, Finance
  unread count and Tasks capture button. Android uses the fade without blur.
- [x] Give iPhone Mail one dock. Preserve filters, counts, automation visibility, sender gating,
  Compose and return behavior.
- [x] Keep bottom controls reachable on narrow web, with small safe areas and keyboard changes.
  Keep the wide sidebar unchanged.
- [x] Restore horizontal page motion and respect Reduce Motion.
- [x] Let the last row scroll clear of the fade and Tasks capture without raising the dock.
  Verify Inbox and Chat use one iPhone safe area and preserve the narrow browser composer.
- [x] Exercise regression paths, changed-file formatting, lint and browser geometry.
- [x] Check mobile types and prepare the existing draft against main with the Markdown Work map.
- [ ] Complete iOS and web exports and confirm required checks on the published candidate.
- [ ] Verify native scrolling, masking, drag, haptics, keyboard, VoiceOver and Reduce Transparency
  in a fresh iPhone build with expo-blur, expo-linear-gradient and masked-view.
- [ ] Obtain visual review and complete required verification before merge.

## December 12 clearance follow-up

The old 100-point list padding left the last row under the fade. With a 34-point bottom inset
the native dock uses 86 points including its 52-point row. Inbox now reserves 142 points through
the fade. Tasks reserves 154 through the add button, while Browse needs only 142. Chat keeps
the 86-point dock inset without a fade over the composer. Narrow web reserves only the overlap
inside scrolling pages because the row already occupies space. The wide sidebar adds none.

A one-worker Vitest selection passed 27 tests in six files (268 unrelated tests filtered out).
Coverage included zero, 34 and 50-point insets, the Inbox-to-Chat switch, disabled Compose,
selected-inbox counts, list paging and narrow versus wide shell behavior. Mobile type checking
and Biome on all 13 changed source and test files passed. The tests use native adapters.
Physical scroll and keyboard checks remain open.

## Earlier evidence and remaining risks

- Main `409f1dad` merged cleanly into the draft. The iPhone shell defers Mail to its own
  shared dock, where inbox selection and sender state live. The page stack moves independently
  of the dock. A source probe counted two Mail bars before and one after.
- `pnpm exec vitest run --maxWorkers=1` passed 146 tests across navigation, native controls,
  Screen, backdrop, workspace layouts, web layout, browser shell, Mail navigation and spending
  views. After lifting Tasks capture above the fade, the two affected suites passed 41/41 again.
  React act and dependency source map warnings remain.
- Changed-file Biome passed on 18 files. Import boundaries, icon, frontend theme and token
  checks passed. `pnpm --dir apps/mobile typecheck` passed on the final source.
- `pnpm --dir apps/mobile build --max-workers 1` could not start locally. The shared verification
  runner returned 75 on 20 admission attempts. Retry when capacity is available. Full verification
  remains outstanding. The [draft checks](https://github.com/coopersully/personal-os/pull/553/checks)
  omit full browser and desktop acceptance.
- In an isolated Chromium fixture using the real browser frame, dock, Screen and Finance composer,
  the Send button originally ended at 742px with the row starting at 684px. It now ends at 682px
  on a 320px screen. Playwright checked the last row, field, retained draft and Send target without
  sending anything. All 12 combinations passed across 320/0, 390/4, 390/34 and 768/0 width/inset
  pairs with visible height changing from 744 to 364 and back. Keyboard resizing was simulated.
  The sidebar remained at 768px. Real mobile Safari and native keyboards still need inspection.
- The browser reserves the row in normal flow. Assistant and Chat keep the fade off fixed controls.
  Native devices need a new binary to load the three rendering modules.
- Markdown is the task record by request. The Work map validator still requires a direct Linear
  issue and blocks merge pending [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).
  This change leaves that gate untouched.
