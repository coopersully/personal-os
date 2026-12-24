# Open each main page on a drawing of your own data

Outcome: a person opens a main page and knows the answer before reading a number. Cooper approved the
drawings for the iPhone app on December 23, 2026. The rules are in [pictures](../design/pictures.md).

## Done

- [x] One shared layout: the sky, the sentence, the drawing, and a sheet for the rest of the page.
- [x] Finances: the hill to payday, payday, spending against the budget, buckets, the plan, net worth, cash.
- [x] Tasks: today's items as an arch, the goal mountain, habit days, project paths, Browse tiles.
- [x] Calendar: today as one sky, with what is next as the title.
- [x] Mail: the letter from the person who has waited longest, and the mail handled today.
- [x] First-run tour with example pages, shown once after permissions and always in Settings.
- [x] Fixes from the first look at the running app: the hidden add button on Accounts, the white block when
  pulling Today, notices over Back, permissions opening late, the repeated alert notice, covered fields in
  New task and New event, the icon picker's edge, loose links on Accounts, raw dates in Budget.

## Evidence

- Each drawing's arithmetic has tests: `runway`, `money-pictures`, `day-sky`, `today-picture`,
  `goal-picture`, `inbox-glance`.
- `components/picture-chrome.test.tsx`, `features/finances/money-pages.test.tsx`, `features/auth/workspace-tour*.test.tsx`.

## Decisions

- iPhone only. The browser and the Mac keep their layout.
- Net worth shows today only, because no history is stored. The hill steps down at real bills and does not
  guess daily spending.
- Leave-by times and the clash and duplicate screens from the mockups are left out: Calendar has no data for them.

## Remaining

- [ ] Look at every page on a simulator: dark appearance, largest text, small iPhone.
- [ ] Merge, then install on Cooper's iPhone.
