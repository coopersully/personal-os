# Make toasts rare, calm and in one place

Outcome: a message shows where the person is looking, and most results need no message at all. Cooper
asked for this on December 24, 2026, and approved the mockups and the five questions the same day. The
rules are in [action feedback](../design/feedback.md).

## Done

- [x] Every toast looks the same: one line in a pill, one at a time, in one place on every page.
- [x] Toasts leave by themselves: 2.5 seconds, or 6 with a button. A held email keeps its 10.
- [x] The pressed button says “Saving…” instead of a loading toast.
- [x] A result that is already visible shows nothing, and a screen reader still hears it.
- [x] A form's problem shows under its field or just above Save.
- [x] A problem that lasts shows as an alert on the page, with its fix.
- [x] A failure never shows the network’s or the code’s own words (`plainReason`): first setup, Today setup,
  rituals, goals, Mail recap, notifications and invites.
- [x] The five questions are in the design docs, `AGENTS.md`, the frontend skill and the code standards.
- [x] On an iPhone the words had no width, so every toast was a narrow, tall shape with nothing to read. The
  library's text box has `flex: 1`, which the iPhone's layout engine combines with an "auto" basis as zero.
  Browsers do not, and the toasts had only been looked at in a browser.
- [x] Seen in an iPhone simulator, in a Release build, every kind in light, dark and the largest text, over a
  sheet and above the keyboard. That look found and fixed four more faults: a toast stayed after its Undo was
  used, it sat 12 points above the round button's row, taller toasts were cramped, and the spinner was out of
  line with the tick.

## Evidence

- `components/action-toast.test.ts`, `components/app-toaster.test.tsx` and
  `components/feedback-places.test.tsx` cover the place, the timing and the wording.
- Feature tests hear every report through `apps/mobile/test/feedback.ts`, also when no toast appears.

## Decisions

- Settings errors no longer have to be toasts. This replaces that rule and the ten-second Undo rule.
- Toasts that have a button wait while VoiceOver is on.
- `apps/web` keeps its own toasts, because the Expo app has replaced it.

## Remaining

- [ ] Look at it on a narrow iPhone, with VoiceOver, and on a real iPhone.
