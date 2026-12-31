# Pictures

A workspace's main pages open on one large drawing made from the person's own data, so the answer
is clear before a number is read. Cooper asked for this on December 23, 2026: the primary pieces
should be more visual, immersive and decorative, and easy to understand at a glance. This page is
the exception to the rules against gradients and illustration in [foundations](foundations.md) and
[system](system.md). It applies to those pages and to [the widgets](#widgets), and to nothing else.

## Rules

- One drawing on a page, at the top, on a full-width sky. Everything else sits on a flat sheet.
- Every shape stands for something real. No invented points, trends or progress. When a value is
  missing, leave its shape out and say so in words.
- The title is a sentence that states the answer. The drawing never says more than the words do.
  A page with a summary over it has its own name as the title, and the summary says the sentence.
- Green is okay, amber is tight, gray is "can't tell". Never red.
- Colors are deep and saturated, never washed out. A bucket fills with its own color, so a page of
  them isn't one color, and only an amber note means it is almost gone or over.
- A drawing sits straight on its workspace's sky and never brings a second one to fade into it. Calendar's
  day is on the same deep blue as its title, with soft light around the sun or moon, and Mail's letter sits
  on soft rings of light, not on scattered icons.
- Events keep their calendar's color on that blue. One too close to it is brightened in its own hue
  (`blockColor`).
- Shapes keep clear of the sheet below, unless they stand on it, like the hill and the envelope.
- Words stay outside the drawing where they can. Text inside it is short and never required.
- Text on the sky meets 4.5:1 contrast. The drawing is one image to assistive technology, or is
  hidden when the title and detail already say everything.
- The drawing draws itself once, when it first appears, and then holds still. It never loops, a tap
  finishes it, and its end state is exactly the still drawing. See [motion](loading-and-motion.md#motion-in-the-expo-app).
- While it loads, a page keeps its own sky, with bars where an answer goes (`waiting: true`). A title that
  is the page's own name is known already, so it shows at once. Finances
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
- Today is itself a summary, so its words are always on the sky, under the weekday, and nothing is blurred.
- Build one with `usePictureSummary` and pass it to `PictureScreen`.

## Building one

- `components/picture-screen.tsx` lays out the page, `components/picture-palette.ts` holds the skies.
- Draw on a 390-wide canvas with `react-native-svg`. Put the shapes in their own pure component that
  takes plain numbers, and the arithmetic in a plain function with tests.
- Page pictures are on iPhone. `hasPictures` is false in the browser and on the Mac, which keep their layout.
  Mail's inbox is the exception: there the drawing and the summary open the list, never the reader
  beside it, and the page's name stays in the header above.
- Notes opens on its drawing everywhere. In a browser and on the Mac it stands beside the words
  (`home-picture.tsx`), and each sheet of paper opens its page.
- A drawing that holds words or record icons can be made of views (`views` on `Picture`), on the same canvas.

## Widgets

Cooper asked on December 25, 2026 for widgets that are more beautiful, clear at a glance and match
these drawings. Each widget is its page's drawing made small, so every rule above holds, except that
a widget never animates.

- One sky, one drawing, one sentence and at most one line of support. A widget never lists numbers.
- Medium and extra large put the drawing beside a light sheet, and large puts it above one. The sheet
  holds whatever can be pressed, or the few things behind the sentence: 3 rows in medium, 5 in large,
  7 in extra large. With nothing to list there is no sheet, and the drawing fills the widget.
- A bigger size shows more of the same answer. It never adds a second question or a second drawing.
- Each workspace has at least two widgets in every size: small, medium, large, extra large (Mac only),
  and the Lock Screen's line, rectangle and circle (iPhone only).
- A question is always the top card of a stack, one at a time, with No on the left and Yes on the right.
- Out of date is gray, and says how old it is. It never says clear or okay.
- Signed out, still loading and failed show words on a gray sky, never a sample drawing.
- On a locked iPhone a drawing gives away no more than the words do. Finances draws only the days to
  payday, Today only the sun, and Mail no initials.
- iOS and macOS can tint a widget or remove its background. Then everything is drawn in white, and
  shape alone has to carry the meaning: a stone is solid when it is done, and open when it isn't.
- Notes has a sheet of paper on pale honey, with a line for each line the note starts with. Lists of
  notes leave out private ones, and the Lock Screen counts notes and to-dos without naming any.
- Decisions is the count and the card in front, on the sky of the workspace that asks. The edges behind
  it are the next cards' own colors. It has no buttons: a tap opens the stack that asks. A locked
  iPhone and the Lock Screen show how many wait and where, never a question.
- Habits are seven stones, one for each day, filled by the share done. An open day is never a miss.
- The Lock Screen has one color. Its drawings are the same shapes in white with cut-outs.

The words, sky and shapes of every widget are decided in `WidgetStory.swift` and `WidgetArt.swift`
(`WidgetLockArt.swift` for the Lock Screen; `HabitWeek.swift`, `NotesGlance.swift`, `OpenDecisions.swift`,
`WorkspacesGlance.swift` and `WidgetPageArt.swift` for the widgets that came after the first set). They use Foundation only, so tests cover them, and the
Mac and the iPhone tell the same story. `WidgetPicture.swift` paints them. Today's sentence mirrors
`packages/domain/src/today-headline.ts`.
