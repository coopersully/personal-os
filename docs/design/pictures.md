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
- Green is okay, amber is tight, gray is "can't tell". Never red.
- Colors are deep and saturated, never washed out. A bucket fills with its own color, so a page of
  them isn't one color, and only an amber note means it is almost gone or over.
- A drawing has no hard edge against its sky. Calendar's day fades out evenly at the top, every hour at
  the same height, and Mail's letter sits on soft rings of light, not on scattered icons.
- Shapes keep clear of the sheet below, unless they stand on it, like the hill and the envelope.
- Words stay outside the drawing where they can. Text inside it is short and never required.
- Text on the sky meets 4.5:1 contrast. The drawing is one image to assistive technology, or is
  hidden when the title and detail already say everything.
- The drawing draws itself once, when it first appears, and then holds still. It never loops, a tap
  finishes it, and its end state is exactly the still drawing. See [motion](loading-and-motion.md#motion-in-the-expo-app).
- While it loads, a page keeps its own sky with bars where the words go (`waiting: true`). Finances
  waits in gray-green, because its green is an answer. Empty and failed states keep the ordinary page
  or a plain gray sky. None of them shows a sample drawing.
- The sentence and the drawing pop into place each time the page opens. `Picture` does this.

## The summary over a page

Cooper approved these [summaries](https://claude.ai/artifact/7qn8uVoH8BPjW4vUicogSk) on December 25, 2026.
They come second to the drawing, and are short and easy to put away.

- The sky keeps the page's own name (To-do, Overview, Wednesday) and its drawing, at the same height in
  every workspace (`summaryArtHeight`), with or without the summary.
- The summary is one sentence, one line, when it was read, and one button. It lies over the blurred
  sheet. The header, the workspace bar and the add button stay sharp and keep working.
- The header's X takes the place of "…" while a summary is open, and turns back into it. "Show summary" is
  the first row of "…".
- It opens by itself only when it is new: once a day, and in Finances also when the answer or the payday
  behind it changes. It never opens over a page that has been scrolled.
- It never covers a question its answer rests on, a problem that lasts, a page that can't tell, or a page
  with nothing to open. Those words go on the sky, under the page's name. Other questions wait under it.
- Today is itself a summary, so its two lines sit at the top of the page and nothing is blurred.
- Build one with `usePictureSummary` and pass it to `PictureScreen`.

## Building one

- `components/picture-screen.tsx` lays out the page, `components/picture-palette.ts` holds the skies.
- Draw on a 390-wide canvas with `react-native-svg`. Put the shapes in their own pure component that
  takes plain numbers, and the arithmetic in a plain function with tests.
- Pictures are on iPhone. `hasPictures` is false in the browser and on the Mac, which keep their layout.
