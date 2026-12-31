# Widgets in every size

Cooper asked on December 28, 2026 for "multiple widgets in every size possibility" in every workspace,
that "stay minimal and beautiful". Contract: [Pictures, Widgets](../design/pictures.md#widgets).
Before this: [Widgets that answer at a glance](widgets-look.md).

"Every size" is small, medium, large, extra large (macOS only; nohmi has no iPad app), and the iPhone
Lock Screen's line, rectangle and circle.

## The set

| Workspace | In every size | Fewer sizes, on purpose |
| --- | --- | --- |
| Today | Today, All of nohmi, [Decisions](open-decisions-widget.md) | |
| Tasks | Checklist, Habits | |
| Calendar | Calendar next, Calendar now | |
| Mail | Needs you, Waiting on | New sender: medium, one question with two buttons |
| Finances | Am I okay, Left to spend | Next bill and Goal: small, medium and one Lock Screen shape. Needs you: medium, one question |
| Notes | Recent notes, One note | |

## Build

- [x] One layout for every size with a list, shared by iPhone and Mac (`WidgetBoard`).
      Exceptions: One note is a sheet of paper (`OneNoteContent`), and the checklist keeps
      `TasksPicture`.
- [x] New widgets: Habits, Recent notes, One note, All of nohmi, and Calendar next on the Mac.
- [x] Check off a yes or no habit, and a to-do in a note, from the widget. Habits that need an amount
      open in nohmi.
- [x] A last-read answer is kept per person, shown as "May be outdated", and removed on sign-out.
- [x] On the Mac, turning Tasks off under Widgets in Settings also closes Habits and removes its kept
      answer.
- [x] An account without a workspace is told so, and its other widgets stay signed in.
- [x] The Mac app opens links to Notes and to a habit.

## Changed on purpose

- "Calendar now" is about all that is left of the day in every size. The one next event is "Calendar
  next".
- Today and Finances rows on a locked iPhone follow the same settings as before. Habits, notes and
  the people being waited on have no name there, except Mail's, which follow Mail's rule.

## Evidence

- [x] Swift tests: `WidgetPagesTests` and `WidgetStoryTests`.
- [x] Each widget rendered on macOS and in an iPhone simulator in each size and looked at: light, tinted, locked, out of date and empty.
- [x] [PR 850](https://github.com/coopersully/personal-os/pull/850) merged with the Mac and iPhone widget checks green (`ci:full`).
- [x] Both apps built with these widgets, December 28.
