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
- Net worth over time comes from the balances the bank reported each day. It starts on the first day every
  account has one, and shows today only when an account is kept by hand. The hill steps down at real bills
  and does not guess daily spending.
- Leave-by times and the clash and duplicate screens from the mockups are left out: Calendar has no data for them.

## After the first look at the drawings on a simulator

- [x] The header keeps the sky's color behind it while a drawing scrolls away, so the clock stays readable.
- [x] Mail doesn't move when a selection starts or ends.
- [x] Amounts round the same way in the words and the drawing. Cash flow has its own words.
- [x] Create and edit sheets end above their button. Bills can be added on iPhone.
- [x] Calendar leads with what is happening now, and looks three hours past midnight for what is next.

## After the look in dark, large text and a small iPhone

- [x] No crashes in dark appearance, at the largest text or on an iPhone SE.
- [x] An account added by hand has a currency, can be given a missing one, and can be removed. A blank
  currency hid net worth.
- [x] Change cost changes a bill's amount. Only the owner can; agents can't.
- [x] Words don't break at large text, and dates move below names.
- [x] Notices on iPhone rest above the bar instead of over the title.
- [x] Shorter drawings on short screens, so tabs and filters clear the round button.
- [x] Each net worth amount rounds the way Cash and the rows do.

## Remaining

- [x] See these last fixes on a simulator. The rest continues in [iphone-mockups](iphone-mockups.md).
- [ ] Install on Cooper's iPhone.
