# Name the pages in the app bar and put Ask within reach

Outcome: a person can read where each button goes, and can ask nohmi from Today and Finances with a
thumb. Fourth step of the December 23 plan to restore the iPhone app's polish. Cooper asked for the
December 8 buttons and pages without the pill.

## Done

- [x] Names under icons, on the page itself. No pill, no glass bar.
- [x] Tasks: To-do, Projects, Lists, Browse. Habits and Goals inside Browse, with a way back.
- [x] One round button: add, write or ask. The unread count of the Finances conversation sits on it.
- [x] Status lines in the workspace switcher, from the same read as Today.
- [x] Account menu grouped by dividers, behind the round n.
- [x] Launch animation that keeps dark mode dark, first-load placeholders, one compact notice, plain times.

## Evidence

- `components/navigation.test.tsx`, `components/workspace-status.test.tsx`, `features/tasks/habits-left.test.tsx`,
  `features/mail/mail-navigation.test.tsx`.

## Decisions

- Habits and Goals inside Browse is the plan's suggested answer to an open question. Cooper can reverse
  it by changing one list in `navigation/workspace-pages.ts`.
- Mail has no bar until an agent brings Decisions and Chat, because one button leads nowhere.

## Remaining

- [ ] Look at the bar on a simulator: small iPhone, larger text, dark appearance.

## After the first look at the running app

- [x] Missed deadlines follow "no red overdue": "Was due" in the row's normal color.
- [x] The menu on a slim Lists row is centered.
- [ ] Fix what the simulator look finds.
