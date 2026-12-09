# 03: Due ritual card on web and macOS

- **Status:** in review (#509)
- **Pull request:** #509, base main (Linear NOH-59)
- **Decisions:** rituals spec, December 8: 6, 7, 10 and 11
  ([docs/design/redesigns/rituals/spec.md](../../design/redesigns/rituals/spec.md))

## Scope

A due morning or evening ritual never opens by itself and never covers the screen. Remove the
full-screen takeover, Snooze on these screens, the 30-second skip hold and the streak warnings.

- **Web (decision 11):** nothing floats. A due ritual is a card at the top of Today
  (`DueRitualCard`, a self-contained component that Today renders, so the Today rebuild in #520 can
  move it). Open shows the steps in place inside the card; Close returns to the card. There is no
  full-viewport ritual surface. Other pages show no ritual.
- **Mac (decision 10):** the small floating card in the lower-right corner is an opt-in desktop
  setting, "Show due rituals on the desktop", off by default and saved with the other desktop
  settings (Settings > Desktop App > Background activity). It replaces the old per-account
  Enable/Pause control for automatic rituals. When it is off nothing floats on its own; the same
  Today card shows in the app. Opening a ritual from quick access still shows it.
- **Skip (decision 6):** one tap, no dialog. The result is a Sonner toast. The ritual API has no
  un-skip or reopen action, so there is no faithful inverse and the toast offers no Undo.
- **Streak (decision 7):** the streak stays as a quiet number with no warnings. The seven-day
  dots strip is removed.

## Acceptance

- A due ritual shows no overlay, modal or fixed-position card on the web, and the page stays
  usable. The card is the first thing on Today and opens in place.
- Skip calls the skip API once with no dialog and confirms through Sonner, with no Undo.
- No streak warning wording and no seven-day strip. Feedback goes through Sonner only.
- On macOS nothing floats unless "Show due rituals on the desktop" is on. When it is on, the card
  does not take focus and opens or minimizes only when asked.

## Verification

- Web vitest for tracking, the ritual bridge and desktop settings; `tsc` for apps/web and e2e.
- Swift ritual tests and Rust ritual tests, including the new desktop-setting gate.
- The rituals Playwright spec (desktop and mobile Chromium).
- Not run: the installed Mac app (multiple displays, Spaces, VoiceOver).

## Follow-ups

- **Menu bar signal, owned by #513:** the menu bar dot and a "Morning check-in" row at the top of
  its dropdown are the Mac's due-ritual signal. The Today menu (`today_menu.rs`) is not on main
  yet, so #513 adds the dot and row; this PR adds only the setting and its gate.
- **Skip Undo:** needs an un-skip action in the ritual API first.
- The floating card's intro sound still plays when it appears (opt-in only now).
- The menu bar's "open current ritual" shows the resting card, not the opened checklist.
- Snooze code paths remain in the server and offline sync, unused by any screen (build order
  step 1 removes them from the API).
- The optional target time and the breathing exercise from the earlier branch were left out.
