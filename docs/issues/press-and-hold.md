# Add press-and-hold menus and swipes

Outcome: holding a row does the few things people do with it, without opening its page first. Cooper
asked for this and approved the whole list on December 25, 2026. The rules and the list are in
[press and hold](../design/press-and-hold.md).

## Done

- [x] One menu for a held row: light tap, row pressed in, right-click on the Mac and the web, and the
  same actions in VoiceOver.
- [x] Tasks: menus on tasks, reminders, lists, projects, habits and goals. Tasks and reminders swipe
  right for Done and left for Tomorrow. Holding the round + chooses what to add.
- [x] Mail: menus on conversations, people you're waiting on and drafts. Swipes stay as chosen in Mail
  settings.
- [x] Calendar: join, directions, block time, edit and delete from any event.
- [x] Finances: transactions, bills and income, accounts and money goals.
- [x] Memory: confirm, correct and move to Trash. Each change reads the memory first, so it never
  changes an older revision.
- [x] Home Screen icon: New task, New event, Write mail, Ask nohmi.
- [x] Holding a row in a list with a selection no longer selects it. Select is in the menu.

## Evidence

- `components/hold-menu.test.tsx`, `features/tasks/row-menus.test.tsx`, `features/links/quick-actions.test.tsx`, and a "from its row" test
  in each workspace's suite.
- The demo account in Chromium at phone width: menus in Tasks, Goals, Mail, Finances and Calendar, by
  right-click; a touch hold in Tasks, and Do today with its Undo.

## Left

- [ ] An iPhone build, then a look on a real iPhone: the tap you feel, the swipes in Tasks and the
  shortcuts on the icon. The native code compiles for the simulator but has not been tried.
- [ ] Rows on Today, with its redesign.
