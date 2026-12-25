# Make loading and animations feel seamless

Outcome: swapping between workspaces flows, pages load before they are needed, and animation only
helps. Cooper asked for this on December 25, 2026. The rubric is in
[loading and motion](../design/loading-and-motion.md#motion-in-the-expo-app). It builds on
[the first round of motion](iphone-motion.md).

## Decisions

Cooper approved these on December 25 from two mockups.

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

## Remaining

- [ ] Record every workspace switch in the iPhone simulator, with fast, normal and slow answers: the
  first frame of the fade, scroll position, the status bar, Back, and the bar around Mail.
