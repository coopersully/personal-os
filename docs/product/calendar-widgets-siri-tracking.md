# Calendar widgets and Siri: tracking notes

These notes stand in for Linear issues that could not be filed when the Calendar stack landed
(December 9–10, 2026). When the nohmi Linear workspace takes new issues again, file each planned
issue below in the `Nohmi` project, copy its acceptance criteria, and link the pull requests named
here. Once the issues exist, move the open follow-ups into them and remove this file and its link
in `workspaces.md`.

Source plan: [Calendar widgets and Siri plan](https://claude.ai/artifact/FXqFYYcrFX7Sa4Ua17fz8q),
approved by Cooper on December 7, 2026. The plan states acceptance as a table of widgets and a
table of Siri phrases rather than numbered criteria; the criteria below restate those rows.

## Pull requests in the Calendar stack

| PR | What it delivered | Existing issues |
| --- | --- | --- |
| #465 | Calendar Next view: what's next, the rest of today and free time | NOH-187, NOH-188 |
| #469 | Dated tasks and reminders beside events, behind one saved toggle (migration `0184_calendar_tasks_toggle`) | NOH-190 |
| #472 | Day checks: meal room, overload and today's must-dos against free time | NOH-189 |
| #503 | Join link on the next event and a redacted (private → "Busy") today answer | NOH-187 |
| #507 | Mac "Calendar now" widget, small and medium | NOH-187 |
| #511 | Next event in the Mac menu bar with join | NOH-187 |
| #521 | iPhone "next" and "now" widgets, two Lock Screen widgets, two Siri phrases | NOH-187 |

NOH-187, NOH-188, NOH-189 and NOH-190 need structured PR links to the pull requests above.

## Planned issues

### 1. iPhone widget target with the small "next" widget

Delivered by #521, on the shared widget target that the Mail stack (#500) built.

- The small Home Screen widget shows the next event, a live countdown and a join button when the
  event is a call. "join" opens the call; any other tap opens Calendar (the plan asked for the
  event itself; deep-linking to one event is not built).
- Widgets read one shared answer and keep counting with the system timer, with no network call per
  minute.
- Events marked private show as "Busy".
- Not built: leave-by time (there is no travel data).

### 2. Lock Screen widgets and the medium "now" widget

Delivered by #521.

- Lock Screen inline: "dentist in 40 min", or the running event "until 3:00 PM". Tapping opens
  Calendar (the plan asked for the event itself).
- Lock Screen rectangular: the next event with its time, then "2 h free until 5:00", or "may be
  outdated" on a cached answer. Tapping opens Calendar.
- Home Screen medium: the next event, then the rest of today with free blocks, and one flag line
  only while it is true.
- A switch hides every title on the Lock Screen ("Hide titles on the Lock Screen", off by default).
  Siri follows it too while the iPhone is locked.

### 3. Mac Calendar widget

Delivered by #507.

- A Calendar widget in the existing Mac widget bundle, small and medium, with the same content as
  the iPhone small and medium widgets. Tapping opens Calendar in the desktop app.

### 4. Mac menu bar countdown

Delivered by #511.

- The next event beside the nohmi menu bar icon ("dentist · 40m"), with today's list and join in the
  menu. Join opens the call; other rows open the event.
- Landed rule agreed with the Today menu bar work (#513): the title names the next event only when
  it starts within 60 minutes, otherwise a running event, otherwise nothing.
- Still owed when #513 lands: #513 composes one menu bar item (needs-you count first, then this
  countdown) by calling `menu_bar::model` and `menu_bar::label`, and #511's own title-setting and
  menu-building in `lifecycle.rs` is removed.

### 5. Siri questions and App Shortcuts

Partly delivered by #521.

- Delivered: "What's next in nohmi?" and "When am I free today in nohmi?" as App Shortcuts. They
  answer in speech with a snippet, need no agent, change nothing and do not open the app.
- Not built: "what does today look like", and the three actions below.

## Not built

- Siri actions: add an event (asks once before writing to Google or iCloud), hold time (a tentative
  block inside nohmi) and join my next meeting.
- Live Activity 15 minutes before the next event, including the server push that starts it.
- Held blocks.
- The large "today and this week" widget and the Lock Screen circle.
- Control Center and Action button controls, and Focus filters.
- Apple Watch.

## Known gaps found in review and left for follow-up

- Repeating iCloud series are reported as not counted: the iCloud sync keeps only the rule, not
  deleted (EXDATE) or moved (RECURRENCE-ID) occurrences. Keeping those in the sync would let the
  answer count them.
- Widget taps open Calendar rather than the tapped event.
- The iPhone copy of `CalendarNow` (`apps/mobile/targets/widgets/_shared/CalendarToday.swift`) and
  `CalendarShortcuts.swift` have no unit test target; only the Mac copy is tested.

## Not verified when the stack landed

- No widget has been seen on a real device or in the macOS widget gallery.
- No Siri phrase has been spoken.
- The menu bar title has not been seen in a running desktop app.
- Nothing has run against a real Google or iCloud calendar.

## For the Tasks iPhone widget (#508)

#508 adds its widget to the same `NohmiWidgets` bundle in
`apps/mobile/targets/widgets/MailNeedsYouWidget.swift`. When it catches up with main it must keep
`CalendarNextWidget()` and `CalendarNowWidget()` in that bundle beside its own widget, and count
App Shortcuts against the limit of 10 (main now registers four: two Mail, two Calendar).
