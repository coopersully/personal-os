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

## Elsewhere

- How a broken connection is shown (Reconnect's place, words and look) belongs to the connection alerts
  work, and what Mail's All includes belongs to [clear decisions](clear-decisions.md).

## Left

- [ ] Look at the pages on an iPhone after the app updates.
