# Give every decision the same card

Outcome: a yes or no looks and works the same in every workspace, and nothing is asked above the
stack. Cooper asked for this and approved the mockups on December 25, 2026. The rules are in
[decisions](../design/decisions.md).

## Done

- [x] One card: fixed place for the buttons, a small picture, one question, one reason.
- [x] Mail: replies, rules, questions about single conversations and new senders in one stack under one
  count. The clipped inner scroll is gone. A reply opens in a sheet.
- [x] Today: setup, the order of rituals, computers, storage and finished replies joined the stack.
  Alerts moved under it.
- [x] On iPhone, Tasks, Calendar and Finances ask at the top of their main page. Finance reviews, tidy-up, payday,
  a dropped account and invites use the card.
- [x] VoiceOver moves to the next question after an answer.
- [x] Two independent reviews. Fixed: a reply names every recipient, “All decided” waits for every read, a
  question being read is never swapped for another owner's, and the person's own words survive sending
  another draft.
- [x] A finance review behind a page of settled ones is found.

## Evidence

- `features/decisions/*.test.tsx`, and each workspace's own suite.
- The demo account in Chromium at phone width, light and dark: every main place a decision shows.

- Mail reads conflicts through the shared `isConflict`, and Finance reviews ask the shared
  `useCurrentSession` whether they are still open, after main sorted those helpers.

## Ships with

One release, because each app build needs room on the Mac mini:

- [Mail pages and the shared summary](mail-inbox-sorted-summary.md), PR 818, and the fix for Sorted
  not scrolling, PR 825.
- [The see-through header and app bar](header-and-bar-blur.md), PR 819.
- [Workspace summaries](workspace-summaries.md), PR 820.

## Left

- [x] A Release build for iPhone of the combined code, then a look at the swipe, a reply opened from
  its picture, larger text, and Sorted scrolling. Passed on 40dfd131 on December 26, 2026, and
  shipped in PR 826.

## Left as they are

- Reviews in Settings, Agents: they finish on the web, so the card would have no answer to give.
- “Needs your input” in Finances chat takes typed answers.
