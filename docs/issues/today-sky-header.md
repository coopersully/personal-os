# Today's header is the sky

Cooper asked on December 30, 2026 for the ritual's landscape to fill the whole Today header and follow the
weather, with the ritual as a small glass line over it. The rules are in
[Today](../design/pages/today.md#iphone-page-approved-december-22-2026). It follows
[Redo Today at a Glance](today-glance-redo.md).
Built in [PR 878](https://github.com/coopersully/personal-os/pull/878).

- [x] The landscape fills the header and shows the hour and the current weather.
- [x] The due ritual is one short line of blurred glass with a progress ring.
- [x] The day's sentence is on the sky, between the weekday and the ritual. It no longer has an X.
- [x] The daily checklist is above Needs you on iPhone, Mac and web, so it is no longer an arrangeable card.
- [x] Handled for you folds, starts folded with a count, and the device remembers it.
- [x] The bars for events left today are gone from the header. Rest of today lists the same events.

## Acceptance

- [x] Tests cover each weather, the moon, the order of sections, the fold and the words' contrast on the sky,
      its clouds, hills, fog and glass: 4.5:1 or better except about 40 minutes at dawn and dusk.
- [x] An independent review found the moon and lightning behind long titles at night, and weak contrast in
      night fog and before dawn. All are fixed.
- [x] Looked at in a browser with the iPhone layout: clear, cloudy, overcast, fog, rain, snow, storm, dusk
      and night; and the Mac and web layout.
- [ ] Seen on an iPhone with real Liquid Glass.
