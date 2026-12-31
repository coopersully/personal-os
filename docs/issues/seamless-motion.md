# Make loading and animations feel seamless

Outcome: swapping between workspaces flows, pages load before they are needed, and animation only
helps. Cooper asked for this on December 25, 2026. The rubric is in
[loading and motion](../design/loading-and-motion.md#motion-in-the-expo-app). It builds on
[the first round of motion](iphone-motion.md).

## Decisions

Cooper approved these on December 25 from two mockups. On December 30 he replaced the first two: see
[pages slide in the direction of travel](page-slide.md).

- Workspaces change with a soft fade. No slide.
- The page's key element pops in quickly and is the most expressive thing in the app.
- Finances' Spending and buckets are more saturated, each bucket in its own color.
- Calendar's sky fades out at the top, with every color at the same height.
- Mail's letter sits on soft rings instead of scattered icons.
- Tasks' arch keeps clear of the sheet below it.

## Done

- [x] Workspaces and the pages in the bar stay in place, and come back where they were left.
- [x] The other workspaces load one at a time once the first page has settled. Hidden pages don't poll,
  and Finances asks the bank for news only when it is opened.
- [x] What went stale is read again when its workspace is opened.
- [x] The header and the bar hold still during a switch.
- [x] Placeholders wait a moment before they show, look like the rows they stand for, and say “Still
  loading…” after four seconds.
- [x] Pictures wait in the page's own color with bars for the words. Gray only means “can't tell”.
- [x] The new drawings.
- [x] Today's headline pops in, on the redesigned page.
- [x] A read that fails on a page nobody is looking at says nothing there and then. It says so when its
  page is opened.
- [x] The rubric, with a short version in `AGENTS.md`.

## Evidence

- Tests: `components/workspace-stage.test.tsx`, `components/motion.test.tsx`,
  `components/placeholder.test.tsx`, `navigation/workspace-order.test.ts`,
  `navigation/on-screen.test.ts`, `features/decisions/read-failure.test.tsx`.
- The real drawings and waiting states rendered in Chromium at 390 points wide. This found and fixed
  two hard edges: Mail's rings and the level behind the spending climb.

## Found in the simulator, December 25

All 20 switches were recorded twice on a build of `ac15a9a` with demo data.

- [x] Going back up the menu cut instead of fading, and the old page could return for a moment. iOS
  stacks the kept pages in menu order (react-native-screens drops the tabs' `zIndex`), so the new page
  was fading in under the old one. Now only the upper page fades, in either direction.
- [x] Finances flashed at full strength before its fade. The opacity was swapped at the moment of the
  switch. Each page now already rests at the opacity its first frame needs.
- [x] The key element showed in place for a frame before it popped, and a drawing left a gap beside it
  while it grew. It starts in the first frame, and a drawing grows only in height.
- The clock changes color over 0.4 seconds, a little longer than the fade. That is iOS's own
  crossfade, started by react-native-screens. Left as it is.

With answers slowed to three seconds:

- [x] Mail's “Inbox” was pushed down when the groups arrived. It now waits for them.
- [x] Finances' next bills were pushed down by the payday row. They now arrive together.
- [x] Mail's waiting list never said “Still loading…”. It does now.
- A Calendar question found after the page is drawn from saved events still goes above the day. The
  saved day is worth more than holding the page back, and the other workspaces load ahead of time, so
  this shows only on a slow first open.

On the fixed build (`ce77004`), all 20 switches faded cleanly in both directions, and so did four
switches in a row each way. Two things were left, fixed after that recording:

- [x] With Reduce Motion, going back up the menu showed an empty screen for a moment. The old page now
  stays solid until the tabs have taken it away.
- [x] A drawing showed in its final place for a frame before it dropped and rose. Its short hold is now
  part of the animation instead of a delay before it.
- [x] At the largest text size, the switches on a ritual's setup page were far larger than its steps.

## Found while Mail was being checked, December 25

- [x] A kept page could freeze when the person came back to it: it looked right, but it didn't scroll or
  open rows. react-native-screens covers a screen with a picture of itself when it is unmounted, and
  reordering kept pages mounts the same screen again under that picture. The library is patched to
  take the picture away. In a patched simulator build, pages scrolled and opened rows after 36 mixed
  switches.

## Last check in the simulator, December 28

Revision `739d75a5`, the one on Cooper's iPhone, with demo data. Good: all 30 switches between the six
workspaces, Reduce Motion, a drawing's first frame, three or four switches in a row 0.16 s apart, a tap
during a fade, Back, and the drawings in dark mode. Fixed after it:

- [x] Going back up the menu, the old page turned pale for about 0.04 s, because iOS takes a few frames
  to put the page under it back. It now stays solid for those frames.
- [x] Tasks and Finances left at their very bottom came back 50 or 34 points higher. The bar of the page
  that was open changed the room below them. `KeptRoom` keeps the room a page had when it was last seen.
- [x] “Still loading…” pushed what was below it down. It now lies over the placeholder.
- [x] Finances' verdict placeholder stood above Next and moved it when it went. It now stands last.
- [x] Mail's Decisions tab arrived late and moved Inbox. The bar opens with the pages it had last time.
- [x] Ritual steps at the largest text size broke words, cut titles off, and hid the field being typed
  in. Buttons now go under their row, tiles take the whole width, and the field scrolls into view.

All six were seen working in a simulator build of `08e415b3`: 38 switches read frame by frame, 0 points
of drift at the bottom, and two rituals finished, at normal and at the largest text size. That check
also showed Calendar's decision card blinking off for 0.05 s. Each routine check of the day marked free
time as unconfirmed, and the question depends on it. A recent answer now stays while it is checked;
tests cover this one, not the simulator.

Left as they are:

- On a slow first open, Mail's list can show for a moment before its summary opens over it. Holding the
  list back would be a wait, and the summary is meant to lie over the page.
- Finances' drawing needs the bills, so it can arrive after the words, in the space kept for it.
- With many steps, “Add step” and “Save” float over a ritual's setup list until it is scrolled.
- On a very slow first open, Finances' decisions arrive after several reads in a row and push Next down
  once. Nothing is held open for them, because there may be nothing to ask.

## Remaining

- [x] See the six fixes above in the simulator.
