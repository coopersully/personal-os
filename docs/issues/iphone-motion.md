# Make the app feel more expressive

Outcome: pages come to life when their content arrives, and a tap anywhere skips the motion. Cooper
asked for this on December 24, 2026. The rules are in
[loading and motion](../design/loading-and-motion.md#motion-in-the-expo-app).

## Done: shared parts

- [x] A tap anywhere finishes everything that is playing and still presses what is under it.
- [x] Cards, sections and rows arrive one after another when they replace a placeholder.
- [x] The plain sky changes into the drawing's sky as the title arrives.
- [x] Drawings draw themselves once: the hill to payday, net worth, the plan, spending, payday, today's
  arch, the goal mountain, project paths and the day's sky.
- [x] Decision cards leave to the side of the answer, and the next card comes forward.
- [x] A finished task's circle pops, and project bars fill.
- [x] Today waits on a placeholder, and its answer and rows arrive together. Checking a row pops its mark.
- [x] Goal, habit and budget bars fill, and a habit's bead pops when a day is logged.
- [x] The rebuilt pages' cards and headings arrive, and the memory sky, the week's towers, a ritual's steps
  and the agents' night draw themselves.
- [x] Mail: the inbox rows arrive one after another, and so does an opened conversation or its summary.
- [x] A tap during a fade leaves every block fully visible, also before its turn has come.
- [x] Drawings and progress bars don't play again on a return to their page.

## Evidence

- `components/motion.test.tsx`, `components/launch-mark.test.tsx`, `features/decisions/decision-stack.test.tsx`.
- Frames of every drawing, the arriving cards and the decision stack, rendered in Chromium at 0, 120, 300,
  600 and 1,200 ms, and after a tap at 100 ms.

## Decisions

- Amounts don't count up, because the numbers on the way would be wrong.

## Remaining

- [x] Repeat the tap test in the iPhone simulator on Today, Memory and Tasks. 51 taps left nothing faint.
- [ ] Watch it on an iPhone.
