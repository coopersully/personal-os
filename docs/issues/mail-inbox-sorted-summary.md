# Give the inbox and the sorted mail their own pages

Outcome: the Inbox page is the person's mail and nothing else, the groups have a page of their own, and
the summary is something short they put away. Cooper asked for this and approved the drawings on
December 25, 2026.

## Done

- [x] Sorted is its own page on iPhone: Needs a reply, Waiting on, Account notices and Filed this
  week. New senders are asked about in [Decisions](decision-cards.md). It opens “Show all” and filed kinds on the Inbox page.
- [x] The summary lies over the blurred list. The drawing, the header and the dock stay in view.
- [x] The header's “…” is an X while the summary is open. **Show summary** is the first row of “…”.
- [x] A new summary opens by itself once. The device remembers the last one dismissed, per account.
- [x] One shared part for every workspace: `page-summary.ts` and `summary-overlay.tsx`.

## Remaining

- [ ] See it in a Release build on a simulator: switching pages, the summary, and scrolling.
- [ ] Bring the approved Mac layout to the browser and the Mac, which keep a simpler summary for now.

## Evidence

- `components/page-summary.test.tsx`, `components/workspace-bar.test.tsx`,
  `features/mail/inbox-picture.test.tsx`, `features/mail/mail-navigation.test.tsx`.

## Decisions

- The page is called Sorted.
- The groups are on iPhone only. The browser and the Mac keep one inbox with its status line.
- Without an agent the summary is the one sentence, once a day, and only while someone is waiting.
