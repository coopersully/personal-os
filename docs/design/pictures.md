# Pictures

A workspace's main pages open on one large drawing made from the person's own data, so the answer
is clear before a number is read. Cooper asked for this on December 23, 2026: the primary pieces
should be more visual, immersive and decorative, and easy to understand at a glance. This page is
the exception to the rules against gradients and illustration in [foundations](foundations.md) and
[system](system.md). It applies to nothing else.

## Rules

- One drawing on a page, at the top, on a full-width sky. Everything else sits on a flat sheet.
- Every shape stands for something real. No invented points, trends or progress. When a value is
  missing, leave its shape out and say so in words.
- The title is a sentence that states the answer. The drawing never says more than the words do.
- Green is okay, amber is tight, gray is "can't tell yet". Never red.
- Words stay outside the drawing where they can. Text inside it is short and never required.
- Text on the sky meets 4.5:1 contrast. The drawing is one image to assistive technology, or is
  hidden when the title and detail already say everything.
- The drawing draws itself once, when it first appears, and then holds still. It never loops, a tap
  finishes it, and its end state is exactly the still drawing. See [motion](loading-and-motion.md#motion-in-the-expo-app).
- The page's loading, empty and failed states keep the ordinary page or a plain gray sky. They never
  show a sample drawing.

## Building one

- `components/picture-screen.tsx` lays out the page, `components/picture-palette.ts` holds the skies.
- Draw on a 390-wide canvas with `react-native-svg`. Put the shapes in their own pure component that
  takes plain numbers, and the arithmetic in a plain function with tests.
- Pictures are on iPhone. `hasPictures` is false in the browser and on the Mac, which keep their layout.
