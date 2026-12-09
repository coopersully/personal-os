# 03: Ritual resting card on web and macOS

- **Status:** in review (#509)
- **Pull request:** #509, base main (Linear NOH-59)
- **Decisions:** 6, 7

## Scope

A due morning or evening ritual rests as a card in the browser and on macOS and never opens by
itself. Remove the full-screen takeover, Snooze on these screens, the 30-second skip hold and the
streak warnings. Skip is one ordinary confirmation. Streak and the 7-day strip stay as quiet
information.

## Acceptance

- A due ritual shows no full-viewport overlay or modal, and the page stays usable.
- Skip takes exactly one confirmation and calls the skip API once; Cancel records nothing.
- No streak warning wording. Feedback goes through Sonner only.
- On macOS the card does not take focus and opens or minimizes only when asked.

## Verification

- Web vitest for tracking and the ritual bridge: 163 tests, plus 120 in the ritual-history,
  desktop settings and overlay files.
- `tsc` passes for apps/web and e2e.
- Swift ritual tests (16) and Rust ritual tests (31) pass.
- Not run: the rituals Playwright spec, and the installed Mac app (multiple displays, Spaces,
  VoiceOver).

## Follow-ups

- The card's intro sound still plays when it appears.
- The menu bar's "open current ritual" shows the resting card, not the opened checklist.
- Snooze code paths remain in the server and offline sync, unused by any screen.
- The optional target time and the breathing exercise from the earlier branch were left out.
