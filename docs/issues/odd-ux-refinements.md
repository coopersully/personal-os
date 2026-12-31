# Odd UX refinements

Requested by Cooper on Dec 30, 2026: find the weird bits of UX and refine them, starting with text that
is indented for no reason (“5 handled today” on Sorted, Reconnect on Sorted and Inbox). The rule is in
[mobile forms](../design/mobile-forms.md).

## Text that lines up

- [x] The shared `Action` button padded its words by 12 points, so it looked indented wherever it stood
  alone. Its words now start on the edge of the text around it, in every workspace.
- [x] Straight inside a group its words line up with the rows (they were 4 points off).
- [x] Text buttons at the end of a form end on the form's edge.
- [x] The one-off margins that worked around this are gone.
- [x] Finance agent steps, budget bucket categories and budget scope accounts were indented twice.
- [x] A test holds the rule.

## Other oddities

- [x] Sorted: “Handled today” is a row like Updates, last on the page, in place of a loose line on top.
- [x] Browser: Settings pages no longer show both Close and a way back to Settings.
- [x] Browser: “Detailed view” in Finances no longer takes an empty band above the page.
- [x] Browser: Templates and Task preferences show their names.
- [x] Task preferences says “Projects and lists”, not “Container sort”.
- [x] Finances Assistant review cards lose their doubled top and bottom padding.
- [x] Calendar: a week that crosses the new year fits its heading on one line.

## Found on an iPhone simulator

- [x] Small gray group titles and footnotes start on the group's edge.
- [x] Seams were missing between event dates and times, List and Project, and Finance agent steps.
- [x] The day chips of a task say “When” and line up with the rows below.
- [x] “New habit” sits under the centered line it answers.
- [x] Mail's list buttons start where the text starts, and Sorted's title is as large as other pages'.
- [x] The summary button names the whole sender: “Reply to Travel Desk”, not “Reply to Travel”.
- [x] A task's time is one row with a small picker, not a wheel pushed off center.
- [x] VoiceOver reads a task's date as a date, not a code.
- [x] Sign in keeps clear of the Back button when the keyboard is open.
- [x] The spending drawing reaches the page's edge near the end of the month.
- [x] A two-way choice stays on the right when it wraps.
- [x] Workspace guidance is a row in a group, not a loose link.
- [x] Settings says Connections for the page called Connections. Texting and Agent steps show their title once.

- [x] Second look: every item above is right on the simulator.
- [x] Chips inside a group have a visible shape, so “Today” no longer reads as indented text.
- [x] A task's reserved time, repeat and estimate are under “Schedule”, not a second “Time”.

## Elsewhere

- How a broken connection is shown (Reconnect's place, words and look) belongs to the connection alerts
  work, and what Mail's All includes belongs to [clear decisions](clear-decisions.md).

## Left

- [x] Look at the pages on an iPhone simulator.
