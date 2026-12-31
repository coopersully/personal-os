# Calendar UX pass

Requested by Cooper on Dec 30, 2026: the grid stops and nothing renders in places, it isn't clear which day is on
screen or what day today is, and the views have different sizes. The rules are in
[Calendar](../design/pages/calendar.md#one-frame-five-views).

## The grid stops

- [x] Day ended at 6 PM or the last event, and an empty day had no grid. It draws all 24 hours.
- [x] Hours grow to fill a tall page instead of leaving a blank band under 11 PM.
- [x] Month had gray blocks around the month, a spare sixth week and a cut-off last row.
- [x] The first load, hidden calendars and an empty day keep the grid on screen.
- [x] iPhone Day ended at 8 PM and drew outlined empty boxes for free time.

## Which day, and what day is today

- [x] A line under every title names today and says how far off the day on screen is.
- [x] Today and the chosen day have their own marks, the same in every view, the week strip and the date picker.
- [x] Today's column and cell are washed in Calendar's blue, and the time now is written in the hour rail.
- [x] Today goes quiet when it is on screen. On iPhone it moved from the menu to beside the title.
- [x] Week on a narrow page opens at the day being looked at, not Sunday.

## One size

- [x] Five views share one frame, one toolbar and one width.
- [x] Titles shorten on a narrow page instead of being cut off.

## Acceptance

- [x] Looked at all five views in a browser at desktop, tall and phone sizes, in light and dark.
- [x] A browser test holds the frame still across views and the hours to the bottom of the page.
- [ ] Seen on an iPhone build and a Mac build that have it.
