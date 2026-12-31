# Press and hold, swipes and shortcuts

Cooper approved this on December 25, 2026 ("Build all of it"). It covers the Expo app: iPhone, and
the web and Mac apps that wrap it.

## Five questions

Ask them in order about one action on one row. The first yes decides.

1. **Is it what people do most with this row?** Keep it in sight. A task has its circle and a
   conversation opens with a tap.
2. **Do people do it to one row after another, and is it easy to take back?** Make it a swipe. Only
   Tasks and Mail have rows like that.
3. **Does it act on this one thing, and can the thing's own page already do it?** Put it in the menu
   that holding the row opens.
4. **Does it need typing, or several choices?** It opens a page. The menu can link to that page, but
   never holds a form.
5. **Is it none of these?** Give it no gesture. Settings, forms, buttons and decision cards have none.

## Rules

- A gesture is never the only way. The same action is on the thing's own page, or in plain sight.
- A sideways swipe is never a tap. The shared rows ignore one that ends on the row it started on; a
  row of its own shape uses `RowPressable` or `HoldPressable`, never a plain `Pressable`.
- Use the page's words. The most used action comes first, and there are at most six
  (`maxHoldActions`).
- A destructive action is last, under a line. One that cannot be undone asks first, here too.
- An action that cannot run on this row is left out, not dimmed. It is dimmed only while another
  change to the same row is being saved.
- There is one menu, `DropdownMenu`. It opens at the finger with one light tap you can feel, and the
  row stays pressed in while it is open.
- A right-click opens the same menu on the Mac and the web. VoiceOver offers the same actions on the
  row itself.
- An event drawn on the hours of the iPhone's Day and Week lifts when it is held. Dragging moves it, and letting go
  where it was picked up opens this same menu.
- A row with no action to offer does nothing when it is held. It does not tap back.
- On a list where several rows can be picked, Select is in the menu. Holding a row no longer starts a
  selection by itself. During a selection rows have no menu and no swipes.
- Swiping right moves the row forward. Swiping left puts it off or away. Each side has one action. A
  swipe with nothing to do on that side does not move the row.

## What each row offers

| Row | Swipe right / left | Hold |
| --- | --- | --- |
| Task, reminder | Done / Tomorrow | Do today, Move to tomorrow, Move to next week, Skip this one (if it repeats), Select, Move to Trash |
| List, project | None | Keep at the top, share (projects), edit |
| Habit | None | Log or undo today, pause, archive |
| Goal | None | Mark complete, pause or resume, delete |
| Conversation | What Mail settings say | Star, read or unread, Reply later, Snooze, Archive, Select |
| Waiting on | None | Not waiting |
| Draft | None | Discard draft |
| Event | None | Join call, Directions, Block time, Edit, Delete |
| Transaction | None | Change category, split, This is a refund, edit, Select, remove (made by hand only) |
| Bill, income | None | Cost, schedule, pause or resume, Not a bill or Not income (only a guess), Mark cancelled |
| Account | None | Sync, add transaction (made by hand only), edit |
| Money goal | None | Confirm progress, pause or resume, edit |
| Note | None | Pin, Move, Move to Trash |
| Memory | None | That's right (only a guess), Correct it, Move to Trash |
| The round + in Tasks (iPhone) | None | Task or reminder, List, Project, Habit, Goal |

The Home Screen icon offers New task, New event, Write mail and Ask nohmi. iOS shows four at most.

Left alone on purpose: chat messages, decision cards, the bottom bar, settings and forms. Holding the
workspace name still slides to another workspace. Today's rows wait for its redesign.

## In code

- `components/hold-menu.tsx`: `useHoldMenu(label, actions)` gives the row its props and the menu.
  Render the menu beside the `Pressable`, never inside it.
- `RecordRow`, `PageRow`, `SheetRow`, `FinanceRow` and `RoundButton` take `hold`. A row of its own
  shape uses `HoldPressable`.
- `components/swipe-row.tsx`: `SwipeRow` takes `left` and `right`. It is a pass-through except on
  iPhone.
- The page and the row share one list of actions, for example `useEventMenu` and
  `useTransactionActions`. Do not write a second copy for the row.
- A row must not start its own network read. `useCalendars(false)` and `useManualCreationRead` use
  what the page already read.
- `modules/quick-actions` hands the picked Home Screen shortcut to `features/links/quick-actions.ts`.
  Names and symbols are in `app.json`, because iOS shows them before nohmi has ever run. Changing
  them needs a new iPhone build.
