# Calendar's agenda as a timeline

Cooper asked on December 25, 2026 for an agenda that is easy to take in, reads as a vertical timeline and
keeps all-day events apart, and for Calendar to stop saying there is no time for lunch when lunch is on the
calendar. The rules are in [Calendar](../design/pages/calendar.md#agenda-timeline).

## Wrong answers

- [x] A named meal counts as room for that meal and as a break, also inside a work day.
- [x] An event that only marks work hours takes no free time from Today and is never an overlap.
- [x] Repeating iCloud and nohmi events are listed on each day they happen, not only the first.
- [x] "Busy" copies from Notion Calendar fold when their note is HTML.
- [x] On iPhone the headline names lunch, not the work day around it.
- [x] Opening a repeating event shows the time that was opened, not the series' first date.

## The page

- [x] One timeline for Agenda on iPhone, browser and Mac, and for the rest of today on Next.
- [x] All-day events are chips, also in Day and in Today at a Glance.
- [x] What is over folds away, now is marked, and free time sits where it falls.

## Acceptance

- [x] Focused tests cover meals, work hours, repeating events, folding, midnight and events that last days.
- [x] Looked at in a browser with fixture data at desktop width in light and phone width in dark.
- [ ] Full checks and merge.
- [ ] Seen on an iPhone build that has it.

## Left as it was

- The week plan, habits and proposals still treat a Work event as busy, so nothing is scheduled over work.
- The event list folds copies at each time a series happens. Next still folds a series only by its first date, as
  before, so it can show a Notion Calendar copy of a later occurrence and ask whether the two are the same.
