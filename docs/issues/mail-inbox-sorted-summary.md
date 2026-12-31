# Give the inbox and the sorted mail their own pages

Outcome: the Inbox page is the person's mail and nothing else, the groups have a page of their own, and
the summary is something short they put away. Cooper asked for this and approved the drawings on
December 25, 2026.

On December 31, 2026 Sorted and Decisions became one page, [Overview](mail-overview.md).

## Done

- [x] Sorted is its own page on iPhone: Needs a reply, Waiting on, Account notices and Filed this
  week. New senders are asked about in [Decisions](decision-cards.md). It opens “Show all” and filed kinds on the Inbox page.
- [x] The summary lies over the blurred list. The drawing, the header and the dock stay in view.
- [x] The header's “…” is an X while the summary is open. **Show summary** is the first row of “…”.
- [x] A new summary opens by itself once. The device remembers the last one dismissed, per account.
- [x] One shared part for every workspace: `page-summary.ts` and `summary-overlay.tsx`.

- [x] Seen in a Release build on a simulator: switching pages, the summary, and scrolling, in light and dark.
- [x] The approved Mac layout, in the browser and the Mac app: the drawing opens the list, and the summary
  lies over the list only. Seen with sample data in light, dark, narrow and wide windows.

## Remaining

- [ ] See in the simulator that a sideways swipe on a row no longer opens it.

## Evidence

- `components/page-summary.test.tsx`, `components/workspace-bar.test.tsx`,
  `features/mail/inbox-picture.test.tsx`, `features/mail/mail-navigation.test.tsx`,
  `features/mail/mail.test.tsx`, `components/steady-press.test.tsx`.

## Decisions

- The page is called Sorted.
- The groups are on iPhone only. The browser and the Mac keep one inbox with its status line.
- In the browser and on the Mac the drawing has no title, because the header right above it says Inbox.
- Without an agent the summary is the one sentence, once a day, and only while someone is waiting.
