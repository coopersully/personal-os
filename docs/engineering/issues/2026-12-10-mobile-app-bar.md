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
- [x] Exercise regression paths, changed-file formatting, lint and browser geometry.
- [x] Check mobile types and prepare the existing draft against main with the Markdown Work map.
- [ ] Complete iOS and web exports and confirm required checks on the published candidate.
- [ ] Verify native scrolling, masking, drag, haptics, keyboard, VoiceOver and Reduce Transparency
  in a fresh iPhone build with expo-blur, expo-linear-gradient and masked-view.
- [ ] Obtain visual review and complete required verification before merge.

## Evidence and remaining risks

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
  issue and blocks merge. No policy changes or tracking substitutions are planned.
