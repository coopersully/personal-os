# Swipe through decisions everywhere

Requested by Cooper on Dec 31, 2026: “make sure all decisions everywhere, I can swipe left and right, and
that's a good animation, and it feels good and beautiful, because I can't do that with these.” The rules
are in [decisions](../design/decisions.md#the-card).

## Why they didn't swipe

- The Mac app and the browser only knew a held mouse. Two fingers on a trackpad did nothing.
- Cards whose answers open something first, such as “Finish this reply”, took no swipe at all.
- Single cards outside a stack (Finance approvals, an item opened from a notification, a project invite)
  never had one.

## Done

- [x] Two fingers on a trackpad move the card. One throw answers one question, however long it coasts.
- [x] Cards that open something swipe too, and settle back as it opens.
- [x] Single cards swipe through `SwipeCard`.
- [x] The card tilts, leaves at the speed it was thrown, fades before the side of a wide page, and settles
  back without a bounce. A quick flick answers. An iPhone ticks when letting go would answer.
- [x] A side with no answer holds the card back.
- [x] A mouse drag that begins on a button or picture no longer presses it.
- [x] A refresh in the middle of a swipe no longer drops the card.
- [x] Months and Invite leave the swipe to the right to their cards on iPhone.

## Evidence

- `decision-stack.test.tsx`: swipe, flick, pull back, a side with no answer, a card that opens something.
- `swipe-card.test.tsx`: a single card answers after it leaves and comes back if still asked.
- `pointer-swipe.web.test.tsx`: trackpad, coasting, scrolling, pinching, mouse drags.
- Browser at Mac size: trackpad on Tasks and Finances, mouse on Calendar and Mail. At phone size: touch
  on all decisions. Each swipe sent exactly one answer.

## Remaining

- [ ] Try it in the installed Mac app and on the iPhone once this build ships. Chromium stood in for both.
