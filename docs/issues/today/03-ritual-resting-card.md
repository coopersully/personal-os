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
  full-viewport ritual surface and focus is never trapped. Other pages show no ritual. After the
  card's own skip or completion removes it, focus moves to the Today content (`#main-content`).
- **Mac (decision 10):** the small floating card in the lower-right corner is an opt-in desktop
  setting, "Show due rituals on the desktop", off by default and saved with the other desktop
  settings (Settings > Desktop App > Background activity). It replaces the old per-account
  Enable/Pause control for automatic rituals. When it is off nothing floats on its own; the same
  Today card shows in the app. A ritual the person opens from quick access still shows, starts as
  the checklist (an already-resting card grows into it), and closes on Minimize while the setting
  is off.
- **Skip (decision 6):** one tap, no dialog. One Sonner toast goes from "Skipping today's ritual…"
  to the same result on the card and in the steps, with the queued copy when the skip waits to
  sync on the Mac. The ritual API has no un-skip or reopen action, so there is no faithful inverse
  and the toast offers no Undo.
- **Streak (decision 7):** the streak stays as a quiet number with no warnings. The seven-day
  dots strip and the "7 days" badge in ritual settings are removed.
- **Preview:** the explicit Show ritual preview in Settings keeps its full-viewport dialog on
  purpose, as a non-recording interim until the editor redo (spec build order step 3). It is the
  only full-viewport ritual surface left on the web.
- **Cleanup:** the unused decorative sky-frame bridge (web hook, Tauri command, Swift handler) is
  removed.

## Acceptance

- A due ritual shows no overlay, modal or fixed-position card on the web, and the page stays
  usable. The card is the first thing on Today and opens in place.
- Skip calls the skip API once with no dialog and confirms through one Sonner toast, with no Undo.
- No streak warning wording and no seven-day strip. Feedback goes through Sonner only.
- On macOS nothing floats unless "Show due rituals on the desktop" is on. When it is on, the card
  does not take focus and opens or minimizes only when asked.

## Operational notes

- **Both surfaces with floating on:** with "Show due rituals on the desktop" on, a due ritual shows
  both as the card on Today in the app and as the floating window. They share one occurrence, so
  finishing or skipping either one settles both.
- **Reset to off:** anyone who chose Enable in the old per-account automatic-rituals control starts
  with the new setting off.
- **Downgrade hazard:** `DesktopSettings` uses `deny_unknown_fields`. Once this version saves
  `showDueRituals` into `desktop.json`, an older desktop build refuses that file at startup
  ("Desktop settings are damaged. Move desktop.json aside to reset them.") and drops the
  per-account profile copy back to defaults. Don't roll the desktop app back past this change
  without moving `desktop.json` aside.

## Verification

- Web vitest for tracking, the ritual bridge and desktop settings, plus the Today layout tests in
  `app.test.tsx`; `tsc` for apps/web and e2e; biome; the frontend theme contract check.
- Swift ritual tests and Rust ritual tests, including the desktop-setting gate and the
  person-opened expand/minimize rules.
- The rituals Playwright spec (desktop and mobile Chromium).
- Not run: the installed Mac app (multiple displays, Spaces, VoiceOver).

## Follow-ups

- **Menu bar signal, owned by #513:** the menu bar dot and a "Morning check-in" row at the top of
  its dropdown are the Mac's due-ritual signal. The Today menu (`today_menu.rs`) is not on main
  yet, so #513 adds the dot and row; this PR adds only the setting and its gate.
- **Skip Undo:** needs an un-skip action in the ritual API first.
- **Master design:** after #502 lands, update its "Current implementation" ritual paragraphs to
  what this PR ships.
- The floating card's intro sound still plays when it appears (opt-in only now).
- Snooze code paths remain in the server and offline sync, unused by any screen (build order
  step 1 removes them from the API).
- The optional target time and the breathing exercise from the earlier branch were left out.
