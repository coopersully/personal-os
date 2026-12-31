# Calendar's header sky

Cooper, December 31, 2026: the headers look good everywhere else, but Calendar's gradient that fades out
into the blue looks sloppy. Smooth it out or make it feel nicer.

## Cause

`DaySkyPicture` drew a second, pale sky (dawn to dusk, left to right) over the page's deep blue one and hid
its top edge behind a short fade. No other workspace has two skies.

## Work

- [x] Draw the day on the page's own blue, with soft light around the sun or moon
- [x] White hours and words; events too close to the blue are brightened in their own hue
- [x] The same drawing in the tour, event pages, setup and Your day
- [x] Your day: its work block was cut off below the card and is visible again
- [x] Compare before and after, by day and at night, in a browser with the real components
- [x] Lint, types and every app test (7,019), then merge
- [ ] Seen on an iPhone build

## Left

- The Calendar widgets (`WidgetArt.swift`) still draw the pale sky.
