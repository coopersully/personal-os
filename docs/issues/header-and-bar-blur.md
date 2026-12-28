# Header and app bar blur, solid icons

Outcome: the header and the app bar blur the content behind them in the same way on every page of the
iPhone and Mac apps, and an icon is solid when it is selected. Cooper asked for both on
December 25, 2026.

## Blur

- [x] One backdrop for the header and the app bar, in the page's color
- [x] iPhone system headers use it instead of an opaque bar
- [x] The web and Mac app bar uses it, and pages scroll behind it
- [x] Today's header and the pages with a picture blur once the picture scrolls away
- [x] Looked at in the browser: phone and desktop widths, light and dark, at rest and scrolled
- [x] Looked at on an iPhone simulator, with pushed pages and sheets (PR 826, December 26)
- [ ] Pages above a workspace blur over their drawing, and a focused field stays clear of the header:
      looked at on the simulator (PR 819)

## Solid icons

- [x] Bar, sidebars, menus, pickers and settings show the solid icon when selected
- [x] Tasks, lists and history, whose icons are only lines, use a solid neighbor
- [x] Messages uses the chat bubble, which has a solid form

## Acceptance

- Content passing under the header fades and blurs exactly as it does under the app bar.
- Nothing starts hidden under a header, and titles are at full strength before scrolling.
- With Reduce Transparency on, both are the opaque page color.
