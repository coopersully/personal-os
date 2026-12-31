# Slide pages in the direction of travel

Outcome: tapping a page in the bar moves the way the person went, and nothing pops. Cooper asked on
December 30, 2026: "stuff pops in when we change pages. Can you make it animate cleanly the same way
that the app bar is switching? … if you know you're going to a page to the right, make it … come in
from the right and to the left … The jump animation overall just kind of feels childish." The rules
are in [loading and motion](../design/loading-and-motion.md#motion-in-the-expo-app).

## Decisions

- Pages in the bar slide sideways by their place in it. Workspaces are picked from a menu, with no left
  or right between them, so they keep their fade.
- The key element no longer pops when a page opens. It fades in only when its answer arrives.
- Drawings still draw themselves once after the app opens, without the overshoot.
- The mark of a checked-off item keeps its small pop, because it answers a tap.

- December 31, 2026, Cooper: "it's doing this weird thing where the last page starts to occlude the
  other page. I want it to swipe normally, like we're moving between the actual pages … They're all
  connected, almost." So both pages move a full width together. The page that was left used to move
  only a third as far, under the new one.

## Done

- [x] `WorkspaceTabs` gives each kept page the side it comes from.
- [x] react-native-screens plays that animation for a page that was already open. It moves the screen to
  the top of the native stack without animation otherwise, so the patch pushes it again.
- [x] The same patch moves the page that is left all the way out, joined to the one coming in.
- [x] `KeyElement` fades, and `popStep` is gone.

- [x] While a slide crosses a dark and a light page, the header has the plain page's solid buttons,
  which can be read on both. A blur leaves with its page, and the next one comes once its page has
  arrived. All of it follows the slides, not the taps (`navigation/bar-trip.ts`), and a tap doesn't
  finish the blur early.
- [x] A page tapped during a slide comes in from its side of the page that is arriving.
- [x] The other pages in the open workspace's bar load ahead of time. Spending had slid in empty.

## Evidence

- iPhone simulator, commit `74c63bb4`, demo data: 38 taps in the bar slid from the correct side on first
  and return visits; ten bursts of three quick taps; scrolling and rows after 16 switches; Habits and back;
  nine workspace switches; Reduce Motion. It found the two problems fixed above.

- iPhone simulator, commit `820c1720`: first visits to six pages arrive filled in; Plan, Overview, Spending
  in 0.3 s brings Spending in from the left; 13 mixed switches keep scroll and rows. It found header
  buttons that vanished between dark and light pages, fixed since.
- iPhone simulator, commit `c66832cf`: header buttons readable in every frame checked, single and quick
  taps, both ways in Tasks and Mail; plain pages and workspace switches unchanged.
- iPhone simulator, commit `5e4e90ee`, fresh native build: in 464 frames mid-slide the two pages met within
  1 pixel, both ways in Finances, Tasks and Mail; ten bursts of three quick taps; scrolling and rows after
  16 switches; Habits and back; Reduce Motion; the workspace fade. The next page's header blur lay over the
  page that was leaving, fixed since.
- iPhone simulator, commit `5a3b8a61`: no color of one page over the other in 31 switches, one or three taps.

- `components/workspace-bar.test.tsx`, `components/workspace-tabs.test.tsx`, `components/motion.test.tsx`.

## Remaining

- Nothing blocks this. The clock and battery can turn white up to 0.1 s before a dark page arrives. The
  likely cause is that the page sets its own status bar color in `picture-chrome.tsx`.
- Known and left: between a dark and a light page, a scrolled page has no header blur while it moves.
  Keeping it would lay a strip of its color over the other page.
