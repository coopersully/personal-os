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

## Done

- [x] `WorkspaceTabs` gives each kept page the side it comes from.
- [x] react-native-screens plays that animation for a page that was already open. It moves the screen to
  the top of the native stack without animation otherwise, so the patch pushes it again.
- [x] `KeyElement` fades, and `popStep` is gone.

- [x] The header keeps its button colors until the new page is under it, and its fade comes in late.
  In the simulator it had changed color before the page moved.
- [x] The other pages in the open workspace's bar load ahead of time. Spending had slid in empty.

## Evidence

- iPhone simulator, commit `74c63bb4`, demo data: 38 taps in the bar slid from the correct side on first
  and return visits; ten bursts of three quick taps; scrolling and rows after 16 switches; Habits and back;
  nine workspace switches; Reduce Motion. It found the two problems fixed above.

- `components/workspace-tabs.test.tsx`, `components/motion.test.tsx`.

## Remaining

- [ ] Watch it in the iPhone simulator, both ways, with quick taps and with Reduce Motion.
